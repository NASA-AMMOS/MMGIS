/** `url` made absolute against the page, which is served from MMGIS' root path. */
export function absoluteUrl(url, location) {
    if (!url || /^[a-z][a-z\d+.-]*:\/\//i.test(url)) return url
    const root = `${location.origin}${(location.pathname || '').replace(/\/+$/, '')}/`
    return new URL(url, root).href
}
