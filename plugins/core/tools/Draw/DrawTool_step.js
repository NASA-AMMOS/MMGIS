/**
 * Whether a Draw template number value is a whole number of `step`s from 0
 * (#1129). value / step is not exact in IEEE-754 (1.2 / 0.1 is
 * 11.999999999999998), so the quotient is compared to its nearest integer
 * within a few units of floating-point error relative to its own size: enough
 * to absorb the rounding, too little to let an off-step value such as
 * 1.0000000001 (step 1) through. Past a quotient of about 1e15 a double has
 * no room left for a fraction of a step, so every value passes there (1e12
 * with step 0.001 and beyond).
 *
 * A step that is not a positive finite number (0, '', negative) constrains
 * nothing, as with HTML <input step>. A quotient that overflows cannot be
 * checked and is rejected.
 */
export function isStepMultiple(value, step) {
    step = Number(step)
    if (!isFinite(step) || step <= 0) return true
    const q = value / step
    if (!isFinite(q)) return false
    return (
        Math.abs(q - Math.round(q)) <=
        4 * Number.EPSILON * Math.max(1, Math.abs(q))
    )
}
