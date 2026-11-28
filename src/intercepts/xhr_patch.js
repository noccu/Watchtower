/** Monkey patch XHR requests */
const SUPPORTED_TYPES = ["", "text", "json"]
function captureXhr() {
    let old = window.XMLHttpRequest.prototype.open;
    window.XMLHttpRequest.prototype.open = function () {
        this.addEventListener("load", relay_xhr);
        return old.apply(this, arguments);
    };
}

function relay_xhr() {
    if (!SUPPORTED_TYPES.includes(this.responseType)) {
        return
    }
    globalThis.dispatchEvent(new CustomEvent(
        "wt-xhr",
        {detail: {
                url: this.responseURL,
                data: this.responseText
        }}
    ))
}

captureXhr()
