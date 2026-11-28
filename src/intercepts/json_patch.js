/** Monkey patch JSON.parse */
function captureJsonParse() {
    const old = JSON.parse
    JSON.wt_parse = old
    JSON.parse = function (_text, _reviver) {
        const parsed = old.apply(this, arguments)
        relay_json(parsed)
        return parsed
    }
}

async function relay_json(parsedData) {
    if (!parsedData) return
    globalThis.dispatchEvent(new CustomEvent(
        "wt-json-parse",
        { detail: parsedData }
    ))
}

captureJsonParse()
