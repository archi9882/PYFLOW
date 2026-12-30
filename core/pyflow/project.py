"""Whole-project scan for Godeye: folders, files, definitions and the links between them.

Godeye starts from the whole project and zooms in: folder -> file -> function. This module
reads every ``*.py`` under a folder (nothing runs) and returns, as plain JSON-ready data:

    modules   each file, named by its path without ``.py`` (``engine/urban/inp``): first docstring
              line, the local modules it imports, and its definitions (top-level functions, classes
              and their methods) with parameters, defaults, annotations and return annotation
    folders   each folder that holds a module: docstring of its ``__init__``, its modules, the
              folders it uses and the folders that use it
    links     folder A -> folder B when a module in A imports a module in B
    calls     function -> function across the project, with the lines of the calls
    tests     ``test_*.py`` files, listed but not drawn
    unparsed  files that could not be read or parsed, with the reason

Calls are followed only where the code names the target: a function or class bound by an
import (also through a package ``__init__`` that re-exports it), ``module.f()`` after
``import module``, a function of the same file, and ``self.method()`` inside a class.
``obj.method()`` needs the type of ``obj`` and is not followed.

Folders whose name starts with ``.`` (``.venv``, ``.git``), ``__pycache__``, ``node_modules``
and ``site-packages`` are skipped.
"""

from __future__ import annotations

import ast
import os

SKIP_DIRS = {"__pycache__", "node_modules", "site-packages"}
FUNCS = (ast.FunctionDef, ast.AsyncFunctionDef)
REEXPORT_DEPTH = 5  # a re-export chain longer than this is treated as unresolved


def scan_project(root: str) -> dict:
    """Scan the folder ``root``; see the module docstring for the result."""
    sources, tests, unparsed = {}, [], []
    for name, path in _python_files(root):
        if os.path.basename(name).startswith("test_"):
            tests.append(name)
            continue
        try:
            with open(os.path.join(root, path), encoding="utf-8") as f:
                sources[name] = (path, ast.parse(f.read(), filename=path))
        except (SyntaxError, UnicodeDecodeError, ValueError) as err:
            unparsed.append({"path": path, "error": f"{type(err).__name__}: {err}"})

    local = set(sources)
    modules, bindings = {}, {}
    for name, (path, tree) in sources.items():
        defs = _definitions(name, tree)
        bindings[name] = _bindings(name, tree, defs)
        modules[name] = {"path": path, "doc": _first_line(ast.get_docstring(tree)),
                         "imports": _imports(name, tree, local), "defs": defs}

    # Calls need every module's bindings, so they come in a second pass.
    found: dict[tuple[str, str], set[int]] = {}
    for name, (_, tree) in sources.items():
        for source, target, line in _calls(name, tree, modules, bindings):
            found.setdefault((source, target), set()).add(line)
    calls = [{"source": s, "target": t, "lines": sorted(lines)} for (s, t), lines in sorted(found.items())]

    folders, links = _folders(modules)
    return {"root": os.path.basename(os.path.abspath(root)), "modules": modules, "folders": folders,
            "links": links, "calls": calls, "tests": sorted(tests), "unparsed": unparsed}


def _python_files(root: str):
    """(module name, path relative to root) for each .py file, in a stable order."""
    for folder, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in SKIP_DIRS)
        for file in sorted(files):
            if file.endswith(".py"):
                path = os.path.relpath(os.path.join(folder, file), root).replace(os.sep, "/")
                yield path[:-3], path


def _first_line(doc: str | None) -> str:
    return (doc or "").strip().split("\n")[0]


def _dotted_module(name: str) -> str:
    """``engine/urban/__init__`` -> ``engine.urban``; ``a/b`` -> ``a.b``."""
    parts = name.split("/")
    return ".".join(parts[:-1] if parts[-1] == "__init__" else parts)


def _module_of(dotted: str, local) -> tuple[str | None, list[str]]:
    """The local module that ``a.b.c.f`` points into (longest match, file or package) and the rest."""
    parts = dotted.split(".")
    for n in range(len(parts), 0, -1):
        for name in ("/".join(parts[:n]), "/".join(parts[:n]) + "/__init__"):
            if name in local:
                return name, parts[n:]
    return None, parts


def _imported(node: ast.Import | ast.ImportFrom, name: str) -> list[tuple[str, str]]:
    """(bound name, dotted name it stands for) for one import statement in module ``name``."""
    if isinstance(node, ast.Import):
        # ``import a.b.c`` binds ``a``; ``import a.b as m`` binds ``m`` to ``a.b``.
        return [(a.asname, a.name) if a.asname else (a.name.split(".")[0], a.name.split(".")[0])
                for a in node.names]
    package = name.split("/")[:-1]
    if node.level > len(package) + 1:
        return []  # a relative import that leaves the project
    base = package[:len(package) - node.level + 1] if node.level else []
    base = ".".join(base + ([node.module] if node.module else []))
    return [(a.asname or a.name, f"{base}.{a.name}".strip(".")) for a in node.names if a.name != "*"]


def _imports(name: str, tree: ast.Module, local) -> list[str]:
    """The local modules that this module's import statements reach (itself excluded)."""
    reached = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            reached |= {_module_of(a.name, local)[0] for a in node.names}
        elif isinstance(node, ast.ImportFrom):
            reached |= {_module_of(dotted, local)[0] for _, dotted in _imported(node, name)}
    return sorted(reached - {None, name})


def _params(fn: ast.FunctionDef | ast.AsyncFunctionDef) -> list[dict]:
    """Parameters in written order; ``kind`` is positional, *, keyword or **."""
    a = fn.args
    text = lambda node: ast.unparse(node) if node is not None else None
    positional = a.posonlyargs + a.args
    defaults = [None] * (len(positional) - len(a.defaults)) + a.defaults  # defaults fill from the right
    out = [{"name": p.arg, "kind": "positional", "annotation": text(p.annotation), "default": text(d)}
           for p, d in zip(positional, defaults)]
    if a.vararg:
        out.append({"name": a.vararg.arg, "kind": "*", "annotation": text(a.vararg.annotation), "default": None})
    out += [{"name": p.arg, "kind": "keyword", "annotation": text(p.annotation), "default": text(d)}
            for p, d in zip(a.kwonlyargs, a.kw_defaults)]
    if a.kwarg:
        out.append({"name": a.kwarg.arg, "kind": "**", "annotation": text(a.kwarg.annotation), "default": None})
    return out


def _definitions(name: str, tree: ast.Module) -> list[dict]:
    """Top-level functions and classes, and the methods directly inside each class."""
    def entry(node, qual, kind, parent):
        item = {"id": f"{name}:{qual}", "name": node.name, "qualname": qual, "kind": kind,
                "line": node.lineno, "doc": _first_line(ast.get_docstring(node)), "parent": parent}
        if kind == "class":
            item["bases"] = [ast.unparse(b) for b in node.bases]
        else:
            item["params"] = _params(node)
            item["returns"] = ast.unparse(node.returns) if node.returns is not None else None
        return item

    defs = []
    for node in tree.body:
        if isinstance(node, FUNCS):
            defs.append(entry(node, node.name, "function", None))
        elif isinstance(node, ast.ClassDef):
            cls = entry(node, node.name, "class", None)
            defs.append(cls)
            defs += [entry(m, f"{node.name}.{m.name}", "method", cls["id"]) for m in node.body if isinstance(m, FUNCS)]
    return defs


def _bindings(name: str, tree: ast.Module, defs: list[dict]) -> dict[str, str]:
    """Names this module can call by, mapped to dotted names: its own top-level definitions and its imports.

    Imports anywhere in the file count (also inside functions); a later import of the same name wins.
    """
    own = _dotted_module(name)
    bound = {d["name"]: f"{own}.{d['name']}" for d in defs if d["parent"] is None}
    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            bound.update(_imported(node, name))
    return bound


def _target(dotted: str, modules: dict, bindings: dict, depth: int = 0) -> str | None:
    """The definition id that a dotted name reaches, following re-exports in packages; None if not local."""
    module, rest = _module_of(dotted, modules)
    if module is None or not rest:
        return None
    ids = {d["id"] for d in modules[module]["defs"]}
    if f"{module}:{'.'.join(rest)}" in ids:
        return f"{module}:{'.'.join(rest)}"
    if f"{module}:{rest[0]}" in ids:
        return None  # e.g. Class.attribute that is not a method
    via = bindings[module].get(rest[0])
    if via is None or depth >= REEXPORT_DEPTH:
        return None
    return _target(".".join([via] + rest[1:]), modules, bindings, depth + 1)


def _dotted(node: ast.expr) -> str | None:
    """``a.b.c`` for a chain of names and attributes, None for anything else (calls, subscripts...)."""
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        base = _dotted(node.value)
        return f"{base}.{node.attr}" if base else None
    return None


def _calls(name: str, tree: ast.Module, modules: dict, bindings: dict):
    """(caller id, callee id, line) for each call in a function or method that reaches a local definition.

    Calls inside a nested function count for the function around it.
    """
    ids = {d["id"] for d in modules[name]["defs"]}
    callers = [(node, node.name, None) for node in tree.body if isinstance(node, FUNCS)]
    callers += [(m, f"{c.name}.{m.name}", c.name) for c in tree.body if isinstance(c, ast.ClassDef)
                for m in c.body if isinstance(m, FUNCS)]
    for fn, qual, cls in callers:
        args = fn.args.posonlyargs + fn.args.args
        self_name = args[0].arg if cls and args else None  # usually ``self``
        for call in (n for n in ast.walk(fn) if isinstance(n, ast.Call)):
            dotted = _dotted(call.func)
            if dotted is None:
                continue
            head, _, rest = dotted.partition(".")
            if head == self_name and rest and "." not in rest:
                target = f"{name}:{cls}.{rest}"
                target = target if target in ids else None
            elif head in bindings[name]:
                target = _target(".".join(filter(None, [bindings[name][head], rest])), modules, bindings)
            else:
                target = None
            if target:
                yield f"{name}:{qual}", target, call.lineno


def _folders(modules: dict) -> tuple[dict, list[list[str]]]:
    """Group modules by folder (``.`` for the project root) and link folders through imports."""
    folder = lambda m: m.rsplit("/", 1)[0] if "/" in m else "."
    members: dict[str, list[str]] = {}
    for m in sorted(modules):
        members.setdefault(folder(m), []).append(m)
    links = sorted({(folder(a), folder(b)) for a, facts in modules.items() for b in facts["imports"]
                    if folder(a) != folder(b)})
    facts = {f: {"doc": modules[f"{f}/__init__"]["doc"] if f"{f}/__init__" in modules else "",
                 "modules": ms,
                 "uses": sorted(b for a, b in links if a == f),
                 "used_by": sorted(a for a, b in links if b == f)}
             for f, ms in members.items()}
    return facts, [list(link) for link in links]
