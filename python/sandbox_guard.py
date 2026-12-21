#!/usr/bin/env python3
"""
Auditoria estática AST e políticas de segurança da sandbox Python (100% stdlib).
Compartilhado por python_sandbox.py e testável sem depender de pandas/numpy/scipy.
"""

import ast
from typing import List, Set

ALLOWED_ROOT_MODULES: Set[str] = {
    "pandas",
    "numpy",
    "scipy",
    "statistics",
    "math",
    "datetime",
    "collections",
    "itertools",
    "functools",
    "decimal",
    "json",
}

# Submódulos perigosos dentro de bibliotecas permitidas (I/O em disco, C FFI, subprocessos)
FORBIDDEN_MODULE_PREFIXES: Set[str] = {
    "scipy.io",
    "scipy.misc",
    "numpy.ctypeslib",
    "numpy.distutils",
    "numpy.f2py",
    "numpy.testing",
    "pandas.io",
    "pandas.testing",
}

FORBIDDEN_IMPORT_NAMES: Set[str] = {
    "ctypeslib",
    "distutils",
    "f2py",
    "testing",
    "io",
}

FORBIDDEN_CALL_NAMES: Set[str] = {
    "eval",
    "exec",
    "compile",
    "open",
    "input",
    "__import__",
    "getattr",
    "setattr",
    "delattr",
    "globals",
    "locals",
    "vars",
    "dir",
    "breakpoint",
    "help",
    "memoryview",
    "exit",
    "quit",
}

FORBIDDEN_ATTR_NAMES: Set[str] = {
    "read_csv",
    "read_excel",
    "read_sql",
    "read_sql_query",
    "read_sql_table",
    "read_json",
    "read_parquet",
    "read_pickle",
    "read_feather",
    "read_hdf",
    "read_fwf",
    "read_table",
    "read_stata",
    "read_sas",
    "read_spss",
    "read_orc",
    "read_xml",
    "to_csv",
    "to_excel",
    "to_sql",
    "to_parquet",
    "to_pickle",
    "to_feather",
    "to_hdf",
    "to_stata",
    "to_orc",
    "to_xml",
    "load",
    "save",
    "savez",
    "fromfile",
    "tofile",
    "loadtxt",
    "savetxt",
    "genfromtxt",
    "fromregex",
    "memmap",
    "loadmat",
    "savemat",
    "whosmat",
    "mmread",
    "mmwrite",
    "ctypeslib",
    "load_library",
    "distutils",
    "f2py",
    "system",
    "popen",
    "spawnl",
    "execv",
    "remove",
    "unlink",
    "rmdir",
    "mkdir",
    "makedirs",
    "open",
    "eval",
    "query",  # evita pd.eval / df.query code injection via string
}


# Dunders inofensivos expostos como metadados por bibliotecas (ex.: pd.__version__).
# Não abrem caminho para escapes: são apenas valores informativos, diferente de
# __class__, __globals__, __subclasses__, etc.
ALLOWED_DUNDER_ATTRS = {"__version__"}


def is_module_allowed(full_name: str, level: int = 0) -> bool:
    if level != 0 or not full_name:
        return False
    root = full_name.split(".")[0]
    if root not in ALLOWED_ROOT_MODULES:
        return False
    for prefix in FORBIDDEN_MODULE_PREFIXES:
        if full_name == prefix or full_name.startswith(prefix + "."):
            return False
    return True


def audit_code_ast(code: str) -> List[str]:
    errors: List[str] = []
    if len(code) > 25_000:
        return ["O código excede o limite máximo de 25.000 caracteres."]
    try:
        tree = ast.parse(code, filename="<sandbox>", mode="exec")
    except SyntaxError as exc:
        return [f"Erro de sintaxe na linha {exc.lineno}: {exc.msg}"]

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if not is_module_allowed(alias.name):
                    errors.append(
                        f"Importação bloqueada: '{alias.name}'. Bibliotecas permitidas: "
                        "pandas, numpy, scipy (sem scipy.io), statistics, math, datetime, "
                        "collections, itertools, functools, decimal, json."
                    )
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            if node.level > 0 or not is_module_allowed(mod, node.level):
                errors.append(f"Importação bloqueada: 'from {mod} import ...'.")
                continue
            for alias in node.names:
                target = f"{mod}.{alias.name}"
                if (
                    alias.name == "*"
                    or alias.name in FORBIDDEN_IMPORT_NAMES
                    or alias.name in FORBIDDEN_ATTR_NAMES
                    or not is_module_allowed(target)
                ):
                    errors.append(f"Importação de submódulo/símbolo bloqueada: '{target}'.")
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("_") and node.attr not in ALLOWED_DUNDER_ATTRS:
                errors.append(f"Acesso ao atributo interno '{node.attr}' bloqueado no sandbox.")
            elif node.attr in FORBIDDEN_ATTR_NAMES:
                errors.append(
                    f"Operação '{node.attr}' bloqueada por segurança (sandbox sem acesso a disco/shell/FFI)."
                )
        elif isinstance(node, ast.Name):
            if node.id.startswith("__") and node.id.endswith("__"):
                errors.append(f"Identificador reservado '{node.id}' bloqueado no sandbox.")
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in FORBIDDEN_CALL_NAMES:
                errors.append(f"Função '{node.func.id}()' bloqueada no sandbox.")

    return sorted(set(errors))
