import DOMPurify from 'dompurify'

// Inline styles may decorate content but not lift it out of its container
const BLOCKED_STYLE_PROPS = [
    'position', 'inset', 'top', 'right', 'bottom', 'left', 'z-index',
    'transform', 'translate', 'pointer-events', 'float',
]
const BLOCKED_STYLE_VALUE = /url\s*\(|expression\s*\(|-moz-binding/i

function restrictInlineStyle(node) {
    if (!node.hasAttribute || !node.hasAttribute('style')) return
    const style = node.style
    BLOCKED_STYLE_PROPS.forEach((prop) => style.removeProperty(prop))
    for (let i = style.length - 1; i >= 0; i--) {
        const prop = style[i]
        if (
            prop.startsWith('inset') ||
            prop.startsWith('margin') && style.getPropertyValue(prop).trim().startsWith('-') ||
            BLOCKED_STYLE_VALUE.test(style.getPropertyValue(prop))
        )
            style.removeProperty(prop)
    }
    if (style.length === 0) node.removeAttribute('style')
}

export function safeHTML(untrusted) {
    DOMPurify.addHook('afterSanitizeAttributes', restrictInlineStyle)
    try {
        return sanitize(untrusted)
    } finally {
        DOMPurify.removeHook('afterSanitizeAttributes')
    }
}

function sanitize(untrusted) {
    return DOMPurify.sanitize(untrusted, {
        ALLOWED_TAGS: [
            'b', 'i', 'em', 'strong', 'span', 'br', 'div', 'p', 'ul', 'ol',
            'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'blockquote',
            'pre', 'code', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th',
            'td', 'hr', 'del', 's', 'sub', 'sup',
        ],
        ALLOWED_ATTR: [
            'class', 'style', 'id', 'href', 'title', 'target', 'rel',
            'colspan', 'rowspan',
        ],
    })
}

// Returns the url if it is http(s) (absolute or relative), otherwise null
export function safeLinkUrl(url) {
    if (typeof url !== 'string') return null
    const trimmed = url.trim()
    if (trimmed === '') return null
    try {
        const protocol = new URL(trimmed, window.location.href).protocol
        if (protocol !== 'http:' && protocol !== 'https:') return null
    } catch (e) {
        return null
    }
    return trimmed
}
