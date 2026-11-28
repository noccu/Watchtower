/** Monkey patch fetch requests */
function captureJsonParse() {
    let old = window.fetch
    window.fetch = function (_url, opts) {
        const resp = old.apply(this, arguments)
        resp.then(data => relay_fetch(data, opts?.body), () => {})
        return resp
    }
}

async function relay_fetch(resp, payload) {
    if (!resp.ok) return
    // Fetch streams only read once.
    try {
        let data = await resp.clone().json()
        globalThis.dispatchEvent(new CustomEvent(
            "wt-fetch",
            {detail: {
                url: resp.url,
                data,
                payload
            }}
        ))
    }
    catch { } // Silenced.
}

captureJsonParse()
