const PATTERN = new RegExp("/(HomeTimeline|UserOriginalsTimeline|UserByScreenName|UserTweets|CommunitiesRankedTimeline|CommunityTweetsTimeline|TweetDetail|BlockedAccountsAll|SearchTimeline|membersSliceTimeline_Query)(?:\\?|$)")
const PLATFORM = "twitter"

var IS_NEW_APP = false

// Markers
const LABEL = document.createElement("span")
LABEL.className = "tweet-label"
const LABEL_CONTAINER = document.createElement("div")
LABEL_CONTAINER.className = "tweet-label-container"
const MESSAGE = document.createElement("div")
MESSAGE.className = "profile-msg"
const MESSAGE_CONTAINER = document.createElement("div")
MESSAGE_CONTAINER.id = "profile-msg-container"


/** @type {Object<string, UserPromise>} */
const USER_MAP = {}

class UserPromise {
    isResolved = false
    resolve(x) {
        if (this.isResolved) return this
        if (this.promise) this.promise.resolve(x)
        else this.promise = Promise.resolve(x)
        this.isResolved = true
        return this
    }
    /** @returns {Promise<User>} */
    get() {
        if (this.promise) return this.promise
        let { promise, resolve } = Promise.withResolvers()
        promise.resolve = resolve
        this.promise = promise
        return promise
    }
}

/** @param {CustomEvent} ev */
async function parseResponse(ev) {
    let m = ev.detail.url.match(PATTERN)
    if (!m) return

    let reqType = m[1]
    console.debug(`Parsing response for: ${reqType}`)
    let resp = isObj(ev.detail.data) ? ev.detail.data : JSON.wt_parse(ev.detail.data)
    if (isObjEmpty(resp.data)) return
    //? Set a global state?
    try {
        switch (reqType) {
            case "UserByScreenName":
                const userRoot = resp.data.user || resp.data.user_result_by_screen_name
                const userResult = userRoot.result
                mapUser(userResult)
                console.debug("New map:", USER_MAP)
                if (userResult.relationship_perspectives?.blocking || userResult.privacy?.protected) {
                    processProfile()
                }
                break
            case "UserTweets":
                // Yes there can be double timeline
                const userRes = resp.data.user.result.timeline_v2 || resp.data.user.result.timeline
                handleInstructions(userRes.timeline.instructions)
                break
            case "CommunityTweetsTimeline":
                handleInstructions(resp.data.communityResults.result.ranked_community_timeline.timeline.instructions)
                break
            case "CommunitiesRankedTimeline":
                handleInstructions(resp.data.viewer.ranked_communities_timeline.timeline.instructions)
                break
            case "TweetDetail":
                handleInstructions(resp.data.threaded_conversation_with_injections_v2.instructions)
                break
            case "HomeTimeline":
                const homeRoot = resp.data.home || resp.data.home_timeline
                handleInstructions(homeRoot.home_timeline_urt.instructions)
                break
            case "UserOriginalsTimeline":
                handleInstructions(resp.data.user_result_by_screen_name.result.profile_user_originals_timeline.timeline.instructions)
                break
            case "BlockedAccountsAll":
                handleInstructions(resp.data.viewer.timeline.timeline.instructions)
                break
            case "SearchTimeline":
                handleInstructions(resp.data.search_by_raw_query.search_timeline.timeline.instructions)
                break
            case "membersSliceTimeline_Query":
                handleCommunitySlice(resp.data.communityResults.result.members_slice.items_results)
                break
        }
    }
    catch {
        console.error(`Couldn't parse ${reqType}`, resp)
    }
}

/** @param {CustomEvent} ev */
async function parseJson(ev) {
    /** @type {object} */
    const data = ev.detail?.data
    if (!data) return
    console.debug(data)

    try {
        if (data.user_result_by_screen_name) {
            const userResult = data.user_result_by_screen_name.result
            if (userResult.profile_user_originals_timeline) {
                handleInstructions(userResult.profile_user_originals_timeline.timeline.instructions)
            }
            else {
                mapUser(userResult)
                console.debug("New map:", USER_MAP)
                if (userResult.relationship_perspectives?.blocking || userResult.privacy?.protected) {
                    processProfile()
                }
            }
        }
        else if (data.home || data.home_timeline) {
            const homeRoot = data.home || data.home_timeline
            handleInstructions(homeRoot.home_timeline_urt.instructions)
        }
        // This can be combined with tweet_result_by_rest_id, but that's included here anyway.
        else if (data.threaded_conversation_with_injections_v2) {
            handleInstructions(data.threaded_conversation_with_injections_v2.instructions)
        }
        else if (data.tweet_result_by_rest_id) {
            mapFromTweetData(data.tweet_result_by_rest_id.result)
        }
    }
    catch {
        console.error("Couldn't parse JSON object", data)
    }
}

/** Process API instructions to map Username -> ID */
function handleInstructions(instructions) {
    for (const inst of instructions) {
        const typeName = inst.type || inst.__typename
        if (typeName == "TimelinePinEntry") {
            handleItem(inst.entry.content)
        }
        else if (typeName == "TimelineAddEntries") {
            for (const entry of inst.entries) {
                const content = entry.content
                // Most things
                const entryType = content.entryType || content.__typename
                if (entryType.endsWith("Item")) {
                    handleItem(content)
                }
                // TweetDetail (/status/)
                else if (entryType.endsWith("Module")) {
                    for (const moduleEntry of content.items) {
                        handleItem(moduleEntry.item)
                    }
                }
            }
        }
    }
    console.debug("New map:", USER_MAP)
}

function handleItem(item) {
    const content = item.itemContent || item.content
    const typeName = content?.itemType || content?.__typename
    switch (typeName) {
        case "TimelineTweet":
            mapFromTweetData(content.tweet_results.result)
            break
        case "TimelineUser":
            mapUser(content.user_results.result)
            break
    }
}

function handleCommunitySlice(memberList) {
    for (let member of memberList) {
        mapUser(member.result)
    }
}

/** Builds map from API user data obj.
 * @returns {User}
*/
function mapUser(userData) {
    let name = userData.core.screen_name || userData.legacy.screen_name
    let curUser = USER_MAP[name]
    // Already mapped
    if (curUser?.isResolved) return
    let id = userData.rest_id
    let hash = userData.id
    /** @type {User} */
    let user = {
        name,
        id,
        hash
    }
    if (!curUser) USER_MAP[name] = new UserPromise().resolve(user)
    else curUser.resolve(user)
}

/** Map relevant users from API tweet data. */
function mapFromTweetData(data) {
    if (!data) return
    // Oh very fun, twitter. APIs should be consistent!
    data = data.tweet || data
    // let tweetId = data.rest_id
    mapUser(data.core.user_results.result)
    let secondaryTweetData = data.legacy.retweeted_status_result || data.quoted_status_result || data.quoted_tweet_results || data.nested_quoted_tweet_results
    if (secondaryTweetData?.result) {
        mapFromTweetData(secondaryTweetData.result)
    }
    let communityData = data.community_results
    if (communityData?.result?.members_facepile_results) {
        for (var user of communityData.result.members_facepile_results) {
            mapUser(user.result)
        }
    }
}

/**
 * @param {MutationRecord[]} recordList
 * @param {MutationObserver} obs
 */
function checkChanges(recordList, _obs) {
    for (let record of recordList) {
        // Tweets container, every tweet load.
        if (
            IS_NEW_APP ?
                record.target.childNodes[0]?.tagName == "LI"
                : record.target.childNodes[0]?.dataset?.testid?.startsWith("cell")
        ) {
            processProfile() // Profile is always accompanied by tweets
            processTweets()
            return
        }
    }
}

/** Utility function to deal with special cases. */
async function processProfile() {
    const profileNameSel = IS_NEW_APP ? ".\\@container[class*=profile-avatar]" : "[data-testid='UserName']"
    const nameEle = document.querySelector(profileNameSel)
    const user = await findUserFromNameContainer(nameEle)
    if (!user || user.name == nameEle.lastUser) return
    nameEle.lastUser = user.name
    checkUser(user).then(data => markProfile(data))
}

/** Finds usernames in tweets and sends unprocessed ones for marking. */
async function processTweets() {
    //? Maybe try to link the tweet's rest_id from API?
    const userElementsSel = IS_NEW_APP ? "[id^='urt:'] > ul > li .\\@container\\/post-actions" : "[data-testid='User-Name']"
    for (let userEle of document.querySelectorAll(userElementsSel)) {
        if (userEle.wtChecked) continue
        userEle.wtChecked = true
        var user = await findUserFromNameContainer(userEle)
        checkUser(user).then(data => markTweet(userEle, data))
    }
}

/** @param {SerializedUser} user */
function markProfile(user) {
    // Clear existing lists as Twitter edits profile info in-place.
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
    if (IS_NEW_APP) {
        document.querySelector(".\\@container[class*=profile-avatar] span.text-body").parentElement.after(container)
    }
    else {
        document.querySelector("[data-testid='UserName']").after(container)
    }
}

/**
 * @param {HTMLElement} userEl
 * @param {SerializedUser} user
*/
function markTweet(userEl, user) {
    if (!user) return
    // Empty container used to enforce horizontal labels in all(?) cases.
    let container = LABEL_CONTAINER.cloneNode()
    for (let list of user.onLists) {
        let label = LABEL.cloneNode()
        label.textContent = list.meta.label
        label.style.backgroundColor = list.meta.color
        container.append(label)
    }
    if (user.onLists.length > 2) {
        userEl.after(container)
    }
    else {
        userEl.firstElementChild.after(container)
    }
}

// Utils //

/** @param {HTMLElement} element */
function findNameElement(element) {
    if (!element
        || (IS_NEW_APP && !element.className.startsWith("@container"))
        || (!IS_NEW_APP && !element.dataset.testid?.startsWith("U"))
    ) {
        return
    }
    // Quote tweets and maybe others do not have links on name.
    // Name span can be split by <img> when name has emotes.
    //? querySelector("span.text-body")
    let nameEl = Array.prototype.find.call(
        element.getElementsByTagName("span"),
        el => el.textContent.startsWith("@")
    )
    if (!nameEl) {
        console.debug("Couldn't find name element for:", element)
        return
    }
    return nameEl
}

/** @param {HTMLElement} element */
function findUserFromNameContainer(element) {
    let nameEl = findNameElement(element)
    if (!nameEl) return
    const username = nameEl.textContent.slice(1)
    let user = USER_MAP[username]
    if (!user) {
        // console.debug("Missing user ID:", username, element, nameEl)
        USER_MAP[username] = user = new UserPromise()
    }
    return user.get()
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
        platform: "twitter",
        user
    })
}

// Reports
function msgResponder(msg, _sender, answer) {
    console.debug("Received:", msg)
    if (msg.action == "get-user") {
        let target = new URL(msg.targetLink)
        let username = target.pathname.split("/")[1]
        let user = USER_MAP[username]
        if (!user) {
            answer(undefined)
            return
        }
        user.get().then(data => {
            answer({
                ...data,
                platform: PLATFORM
            })
        })
        return true
    }
}

function isObj(x) {
    return typeof x === "object" && !Array.isArray(x)
}
function isObjEmpty(obj) {
    for (const _ in obj) return false
    return true
}

function onLoad() {
    globalThis.addEventListener("wt-xhr", parseResponse)
    globalThis.addEventListener("wt-fetch", parseResponse)
    globalThis.addEventListener("wt-json-parse", parseJson)
    chrome.runtime.onMessage.addListener(msgResponder)
    window.addEventListener("DOMContentLoaded", () => {
        let root = document.body.querySelector("[id^='urt:'] > ul")
        if (root || document.body.querySelector("[class^='@cont']")) {
            IS_NEW_APP = true
        }
        else {
            // root = document.body.querySelector("main div[aria-label$='timeline'] div[aria-label^='Timeline']")
            root = document.getElementById("react-root")
        }
        if (!root && IS_NEW_APP) {
            root = document.body.querySelector("main")
        }
        if (!root) {
            console.warn("Couldn't find root.")
            return
        }
        const tweetObserver = new MutationObserver(checkChanges)
        tweetObserver.observe(root, { childList: true, subtree: true })
    })
}

onLoad()
console.log(`${chrome.runtime.getManifest().name} loaded.`)
