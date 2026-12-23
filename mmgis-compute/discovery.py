"""Discover backend plugin Python compute handlers from plugins/<container>/backend/*/plugin.json."""

import importlib.util
import json
import os
import sys


def discover_operations(root_dir):
    """Scan plugins/*/*/backend/*/plugin.json (and plugins/*/backend/*/plugin.json) for python handlers.

    Returns a dict mapping "<plugin_id>:<op_name>" -> {
        "plugin_id": str,
        "plugin_dir": str,
        "module_path": str,
        "operation": str,
    }
    """
    plugins_dir = os.path.join(root_dir, "plugins")
    operations = {}
    if not os.path.isdir(plugins_dir):
        return operations

    for container in sorted(os.listdir(plugins_dir)):
        backend_dir = os.path.join(plugins_dir, container, "backend")
        if not os.path.isdir(backend_dir):
            continue
        for plugin_name in sorted(os.listdir(backend_dir)):
            plugin_dir = os.path.join(backend_dir, plugin_name)
            manifest_path = os.path.join(plugin_dir, "plugin.json")
            if not os.path.isfile(manifest_path):
                continue
            try:
                with open(manifest_path, "r", encoding="utf-8") as fh:
                    manifest = json.load(fh)
            except Exception:
                continue

            py_cfg = manifest.get("python")
            if not isinstance(py_cfg, dict):
                continue
            rel_module = py_cfg.get("module")
            ops = py_cfg.get("operations")
            if not isinstance(rel_module, str) or not rel_module.strip():
                continue
            if not isinstance(ops, list) or not ops:
                continue

            abs_plugin_dir = os.path.realpath(plugin_dir)
            abs_module = os.path.realpath(os.path.join(abs_plugin_dir, rel_module))
            # Prevent path traversal outside the plugin directory
            if not (
                abs_module == abs_plugin_dir
                or abs_module.startswith(abs_plugin_dir + os.sep)
            ):
                continue
            if not os.path.isfile(abs_module):
                continue

            plugin_id = manifest.get("id") or f"{container}-{plugin_name.lower()}"
            for op in ops:
                if not isinstance(op, str) or not op.strip():
                    continue
                key = f"{plugin_id}:{op}"
                operations[key] = {
                    "plugin_id": plugin_id,
                    "plugin_dir": abs_plugin_dir,
                    "module_path": abs_module,
                    "operation": op,
                }

    return operations


_MODULE_CACHE = {}


def load_handler(entry):
    """Import (with caching) the plugin's Python module and return the callable for entry['operation']."""
    module_path = entry["module_path"]
    op_name = entry["operation"]

    mod = _MODULE_CACHE.get(module_path)
    if mod is None:
        plugin_dir = entry["plugin_dir"]
        scripts_dir = os.path.dirname(module_path)
        for p in (scripts_dir, plugin_dir):
            if p not in sys.path:
                sys.path.insert(0, p)
        safe_name = "mmgis_plugin_" + str(abs(hash(module_path)))
        spec = importlib.util.spec_from_file_location(safe_name, module_path)
        if spec is None or spec.loader is None:
            raise RuntimeError(f"Unable to load spec for {module_path}")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        _MODULE_CACHE[module_path] = mod

    handlers = getattr(mod, "HANDLERS", None)
    if isinstance(handlers, dict) and op_name in handlers:
        return handlers[op_name]

    fn = getattr(mod, f"handle_{op_name}", None) or getattr(mod, op_name, None)
    if callable(fn):
        return fn

    raise KeyError(f"Operation '{op_name}' not exported by {module_path}")
