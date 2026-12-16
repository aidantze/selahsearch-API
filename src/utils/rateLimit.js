// utils/rateLimit.js
// Limits how often explanations can be requested, as each one uses the Gemini quota. Gemini can't
// count requests itself, so this happens before it is called.
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const MINUTE = 60 * 1000;

function limiter(options, message) {
    return rateLimit({
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: { error: message, code: 'rate_limited' },
        ...options
    });
}

/** Each visitor's own limit. Cloudflare, in front of Render, sets the header to their address. */
const perVisitor = limiter({
    windowMs: 10 * MINUTE,
    limit: () => Number(process.env.EXPLANATIONS_PER_VISITOR ?? 10),
    identifier: 'visitor',
    keyGenerator: req => ipKeyGenerator(req.get('cf-connecting-ip') || req.ip)
}, "You've asked for a lot of explanations. Please try again in 10 minutes.");

/** A limit for everyone together, in case requests come from many addresses. Caps the cost too. */
const overall = limiter({
    windowMs: 24 * 60 * MINUTE,
    limit: () => Number(process.env.EXPLANATIONS_PER_DAY ?? 300),
    identifier: 'everyone',
    keyGenerator: () => 'everyone'
}, "AI explanations have reached their limit for today. Please try again tomorrow.");

module.exports = { explanationLimits: [perVisitor, overall] };
