// Works out which invite a new member used, by comparing how many times each invite had been
// used before they joined with how many times it has been used now.

/** Snapshot of a guild's invites: code -> { uses, inviterId }. */
function snapshot(invites) {
    return new Map(invites.map((invite) => [invite.code, { uses: invite.uses ?? 0, inviterId: invite.inviter?.id ?? invite.inviterId ?? null }]))
}

/**
 * The invite used between `before` and `after`, or null when it can't be told for sure
 * (none or more than one changed, e.g. two people joined at the same time).
 */
function findUsedInvite(before, after) {
    const used = []
    for (const [code, now] of after) {
        if (now.uses > (before.get(code)?.uses ?? 0)) used.push({ code, ...now })
    }
    // An invite that reached its maximum uses is deleted, so it is missing from `after`
    if (used.length === 0) {
        const gone = [...before].filter(([code]) => !after.has(code))
        if (gone.length === 1) {
            const [code, old] = gone[0]
            return { code, ...old, uses: old.uses + 1 }
        }
    }
    return used.length === 1 ? used[0] : null
}

module.exports = { snapshot, findUsedInvite }
