//todo: /explore accounts
const PLATFORM = "patreon"
const IGNORED_LOCATIONS = ["", "messages", "notifications", "settings"]

// Markers
const LABEL = document.createElement("span")
LABEL.className = "wt-label"
const LABEL_CONTAINER = document.createElement("div")
LABEL_CONTAINER.className = "wt-label-container"
const MESSAGE = document.createElement("div")
MESSAGE.className = "profile-msg"
const MESSAGE_CONTAINER = document.createElement("div")
MESSAGE_CONTAINER.id = "profile-msg-container"

const USER_MAP = {}
var NEW_LAYOUT = false


/**@argument {URL|Location} path */
function getNamedPath(path) {
    const parts = path.pathname.split(/[\/?]/)
    const loc = ["checkout", "cw"].includes(parts[1]) ? parts[2] : parts[1]
    return { root: parts[1], loc }
}

async function parseLocation() {
    const { root, loc } = getNamedPath(location)
    if (root == "cw") NEW_LAYOUT = true
    if (IGNORED_LOCATIONS.includes(loc)) return
    else if (loc == "explore") {
        console.warn("Not implemented")
    }
    // Assume user page
    else {
        processProfile(loc)
    }
}

/**
 * Process profile pages
 * @param {string} username
 * */
async function processProfile(username) {
    var userId, campaignId

    // Attempt 1: Find from page data.
    const data =
        NEW_LAYOUT ?
            document.body.querySelector("#structured-data") :
            document.head.querySelector("script[type='application/ld+json']")
    if (data) {
        const parsed = JSON.parse(data.textContent)
        // Safety check
        if (parsed.mainEntity.alternateName.toLowerCase() != username.toLocaleLowerCase()) {
            console.warn("Found data does not match user.")
            return
        }
        const rePat = /(campaign|user)\/(\d+)\//
        const keyList = [parsed.primaryImageOfPage.contentUrl, parsed.mainEntity.image.contentUrl]
        const idData = keyList.reduce((o, x) => {
            const [_, k, v] = x.match(rePat)
            o[k] = v
            return o
        }, {})
        campaignId = idData.campaign
        userId = idData.user
    }
    // Attempt 2: Use API.
    // Should error if 404 or deprecated.
    try {
        if (campaignId && !userId) {
            const campaignInfo = await fetch(`https://www.patreon.com/api/campaigns/${campaignId}`).then(d => d.json())
            userId = campaignInfo.data.relationships.creator.data.id
        }
        else if (userId && !campaignId) {
            const userInfo = await fetch(`https://www.patreon.com/api/user/${userId}`).then(d => d.json())
            campaignId = userInfo.data.relationships.campaign.data.id
        }
    }
    // Attempt 3: Try other page data (inconsistent, deep search).
    catch {
        if (campaignId && !userId) {
            for (let s of document.body.querySelectorAll("script[nonce]")) {
                if (!s.textContent.slice(20, 60).includes("FirstSectionProvider")) continue
                const m = s.textContent.match(/\\"user\\":{\\"id\\":\\"(\d+)\\"/)
                if (!m) continue
                userId = m[1]
                break
            }
        }
    }
    // Give up
    if (!campaignId || !userId) {
        console.warn(`Couldn't find all IDs. Found user ${userId}, campaign ${campaignId}`)
        return
    }


    /** @type {User} */
    const user = {
        id: userId,
        name: username,
        campaign_id: campaignId
        // info.author.name is the displayname and not usable
    }
    // Looks like Patreon names are case-insensitive, but we'll keep the original URL's capitalization.
    // That's why it's not done in getNamedPath().
    USER_MAP[username.toLowerCase()] = user
    checkUser(user).then(data => markProfile(data))
}

/** @param {SerializedUser} user */
async function markProfile(user) {
    // Clear existing mark just in case.
    document.getElementById(MESSAGE_CONTAINER.id)?.remove()
    if (!user) return // Not on a list
    let container = MESSAGE_CONTAINER.cloneNode()
    for (let list of user.onLists) {
        /** @type {HTMLDivElement} */
        let msgCopy = MESSAGE.cloneNode()
        msgCopy.textContent = `${list.meta.label}\n${list.meta.msg}`
        msgCopy.style.backgroundColor = list.meta.color
        container.append(msgCopy)
    }
    // Central user info, under the post count.
    if (NEW_LAYOUT) {
        const username_header = await domExist("[data-tag=creator-header] [class$=nameRow]")
        let gridAreas = getComputedStyle(username_header.parentElement).gridTemplateAreas
        username_header.parentElement.style.gridTemplateAreas = gridAreas.replace(
            /"(name) ([^"]+)"/, '"$1 $2" "wt-marker $2"'
        )
        username_header.after(container)
    }
    else {
        document.querySelector("ul[class^=sc-]").after(container)
    }
}

// Communication //

/**
 * @param {User} user
 * @returns {Promise<SerializedUser>} */
function checkUser(user) {
    console.debug("Checking user:", user)
    if (!user) return Promise.resolve()
    return chrome.runtime.sendMessage({
        action: "check-user",
        platform: PLATFORM,
        user
    })
}

// Reports
function msgResponder(msg, _sender, answer) {
    console.debug("Received:", msg)
    if (msg.action == "get-user") {
        let username = getNamedPath(new URL(msg.targetLink)).loc
        let user = USER_MAP[username.toLowerCase()]
        if (!user) {
            answer(undefined)
            return
        }
        answer({
            ...user,
            platform: PLATFORM
        })
    }
}

// Load //

function onLoad() {
    chrome.runtime.onMessage.addListener(msgResponder)
    window.addEventListener("DOMContentLoaded", parseLocation)
}

onLoad()
console.log(`${chrome.runtime.getManifest().name} loaded.`)
