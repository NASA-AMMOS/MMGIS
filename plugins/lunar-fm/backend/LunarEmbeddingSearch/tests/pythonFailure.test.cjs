const assert = require('node:assert/strict')
const test = require('node:test')
const { describePythonFailure, stderrTail } = require('../pythonFailure')

test('a missing interpreter points to LUNARFM_PYTHON without exposing the executable path', () => {
    const error = { code: 'ENOENT', path: 'C:/Users/example/private/python.exe' }
    assert.match(describePythonFailure(error), /interpreter not found.*LUNARFM_PYTHON/)
    assert.doesNotMatch(describePythonFailure(error), /Users|private/)
})

test('Python stderr is bounded for logging and is not copied to the client', () => {
    const stderr = [
        'Traceback (most recent call last):',
        '  File "C:/Users/example/private/fewShot.py", line 9, in <module>',
        '    import numpy as np',
        "ModuleNotFoundError: No module named 'numpy'",
        '',
    ].join('\r\n')
    assert.equal(stderrTail(stderr).split('\n').length, 3)
    assert.match(stderrTail(stderr), /ModuleNotFoundError/)
    assert.match(describePythonFailure({ code: 1, stderr }), /Python ran but failed: missing NumPy/)
    assert.doesNotMatch(describePythonFailure({ code: 1, stderr }), /Users|private/)
    assert.doesNotMatch(describePythonFailure({ code: 1, stderr: "ModuleNotFoundError: No module named 'private-module'" }), /private-module/)
})
