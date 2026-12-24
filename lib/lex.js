// gun/lib/lex.js — fluent builder (and string matcher) for LEX queries.
//
// LEX ("lexical expression") is GUN's query object: a plain object whose
// one-character keys describe what to fetch, e.g. {'#': soul, '.': {'*':
// 'pre'}}. This plugin adds a chainable builder so callers can write
// gun.lex().hash('soul').in().prefix('pre') instead of hand-writing the
// object. Builder methods map 1:1 onto LEX keys:
//   '#' hash(h) / of()   soul (of() nests a new Lex under '#')
//   '.' in()             key/field (returns the NEW nested Lex, not this)
//   '*' prefix(p)        string prefix
//   '>' more(m)          lower bound (inclusive, lexical string compare)
//   '<' less(le)         upper bound (inclusive)
//   '=' return(r)        exact match
//   '%' limit(l)         byte/size limit hint (honoured by lib/store.js GET)
//   '-' reverse(rv)      reverse order (defaults to 1)
//   '+' includes(i)      stored as-is; nothing in lex.match reads it
// Builder methods other than in()/of() return `this`, so they chain.
//
// Loading: opt-in plugin. No file in this repo requires or script-tags it
// (verified by grep); users load `gun/lib/lex.js` themselves. In the
// browser it binds to window.Gun, in Node to require('../gun').
// Exports (on the Gun constructor, global side effect):
//   Gun.Lex            the factory lex(gun) -> new Lex instance
//   Gun.Lex.match(t,o) string-vs-LEX matcher (see below)
//   Gun.chain.lex()    gun.lex() returns a Lex bound to that chain, whose
//                      .map(...) calls gun.map(lexObj, ...). That works
//                      because gun.js Object.plain() accepts any object
//                      whose toString tag is [object Object] (a Lex is).
// Note: gun.js has its own internal LEX matching (String.match there);
// this file's lex.match is a separate copy and is not used by core.
(function (Gun, u) {
    /**
     * 
     *  credits: 
     *      github:bmatusiak
     * 
     */    
    var lex = (gun) => {
        function Lex() {}

        Lex.prototype = Object.create(Object.prototype, {
            constructor: {
                value: Lex
            }
        });
        Lex.prototype.toString = function () {
            return JSON.stringify(this);
        }
        Lex.prototype.more = function (m) {
            this[">"] = m;
            return this;
        }
        Lex.prototype.less = function (le) {
            this["<"] = le;
            return this;
        }
        Lex.prototype.in = function () {
            var l = new Lex();
            this["."] = l;
            return l;
        }
        Lex.prototype.of = function () {
            var l = new Lex();
            this.hash(l)
            return l;
        }
        Lex.prototype.hash = function (h) {
            this["#"] = h;
            return this;
        }
        Lex.prototype.prefix = function (p) {
            this["*"] = p;
            return this;
        }
        Lex.prototype.return = function (r) {
            this["="] = r;
            return this;
        }
        Lex.prototype.limit = function (l) {
            this["%"] = l;
            return this;
        }
        Lex.prototype.reverse = function (rv) {
            this["-"] = rv || 1;
            return this;
        }
        Lex.prototype.includes = function (i) {
            this["+"] = i;
            return this;
        }
        Lex.prototype.map = function (...args) {
            return gun.map(this, ...args);
        }
        Lex.prototype.match = lex.match;
        
        return new Lex();
    };

    // lex.match(t, o): does string t satisfy LEX o? `o` defaults to `this`
    // (so lexInstance.match(t) works) and a string o means {'=': o}.
    // Evaluation order, first decisive rule wins:
    //   1. non-string t           -> false
    //   2. t equals the first set of '=', '*', '>', '<' -> true
    //   3. '=' set (and not equal) -> false
    //   4. t starts with '*' (or, if no '*', with '>') -> true
    //   5. '*' set (and no prefix) -> false
    //   6. both '>' and '<' set   -> '>' <= t <= '<' (lexical compare)
    //   7. only '>' set           -> t >= '>';  only '<' set -> t <= '<'
    //   8. otherwise (empty LEX)  -> false
    // Note the local `var u` shadows the outer `u`; both are undefined.
    lex.match = function(t,o){ var tmp, u;
        o = o || this || {};            
        if('string' == typeof o){ o = {'=': o} }
        if('string' !== typeof t){ return false }
        tmp = (o['='] || o['*'] || o['>'] || o['<']);
        if(t === tmp){ return true }
        if(u !== o['=']){ return false }
        tmp = (o['*'] || o['>']);
        if(t.slice(0, (tmp||'').length) === tmp){ return true }
        if(u !== o['*']){ return false }
        if(u !== o['>'] && u !== o['<']){
            return (t >= o['>'] && t <= o['<'])? true : false;
        }
        if(u !== o['>'] && t >= o['>']){ return true }
        if(u !== o['<'] && t <= o['<']){ return true }
        return false;
    }

    Gun.Lex = lex;

    Gun.chain.lex = function () {
        return lex(this);
    }

})((typeof window !== "undefined") ? window.Gun : require('../gun'))