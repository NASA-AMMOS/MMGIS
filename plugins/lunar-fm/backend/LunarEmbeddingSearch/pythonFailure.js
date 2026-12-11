function stderrTail(stderr) {
    return typeof stderr === 'string'
        ? stderr.trim().split(/\r?\n/).slice(-3).join('\n').slice(-1500)
        : ''
}

function describePythonFailure(error) {
    if (error.code === 'ENOENT') {
        return 'Python interpreter not found. Set LUNARFM_PYTHON to the Python executable and restart MMGIS.'
    }
    if (error.code === 'EACCES' || error.code === 'EPERM') {
        return 'Python interpreter could not be started. Check that MMGIS can execute LUNARFM_PYTHON.'
    }

    const lastLine = stderrTail(error.stderr).split('\n').at(-1)
    const missing = /^ModuleNotFoundError: No module named '([^']+)'$/.exec(lastLine)
    if (missing) {
        const packages = { numpy: 'NumPy', PIL: 'Pillow', sklearn: 'scikit-learn' }
        const dependency = Object.hasOwn(packages, missing[1]) ? packages[missing[1]] : 'a required module'
        return `Python ran but failed: missing ${dependency}. Install the few-shot dependencies in the configured interpreter.`
    }
    if (/^(ImportError|ModuleNotFoundError):/.test(lastLine)) {
        return 'Python ran but failed: could not import a dependency. Check the server log for details.'
    }
    if (error.killed && error.signal === 'SIGTERM') {
        return 'Python ran but failed: training timed out. Check the server log for details.'
    }
    return 'Python ran but failed to train the model. Check the server log for details.'
}

module.exports = { describePythonFailure, stderrTail }
