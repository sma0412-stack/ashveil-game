/**
 * Writes the C++ battle engine from the TypeScript one, so every rule is written once.
 *
 *   node tools/generate-cpp.mjs           write cpp/src/generated/
 *   node tools/generate-cpp.mjs --check   exit 1 if what is there is out of date (used by the tests)
 *
 * It takes src/battle/*.ts and what they use from src/core, strips the types, and translates each function to C++ on top of
 * the small runtime in cpp/include/ashveil/js.h. Only the part of the language the engine uses is supported: anything else stops
 * the run with the file and the code in question; then write that rule another way, or add the feature here and in js.h.
 *
 * How things map: a value is a js::V; numbers and conditions stay double and bool as far as their type is plain from the code.
 * Classes are records with functions around them (Battle_useMove(self, {...})). Arguments go in braces because C++ works those
 * out left to right, like JavaScript, and the order matters for random numbers.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { parseAst } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "cpp", "src", "generated");
/** What the rest of the C++ core calls, besides the methods of Battle and BattleCreature. */
const ROOTS = [["src/battle/ai.ts", "chooseActions"], ["src/battle/expert.ts", "ponderAll"], ["src/battle/expert.ts", "think"], ["src/core/bag.ts", "treat"]];
/** The classes that are translated; a method of anything else (the random source) is a function kept in a property. */
const CLASSES = ["Battle", "BattleCreature", "GameData"];

// ---------------------------------------------------------------- reading the modules
const modules = new Map();
let current = null; // the module whose code is being translated, for error messages
function stop(node, why) {
  const code = node && current ? current.code.slice(node.start, node.end).replace(/\s+/g, " ").slice(0, 200) : "";
  throw new Error(`${current ? relative(root, current.file) : ""}: ${why}\n    ${code}`);
}
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const code = transformSync(readFileSync(file, "utf8"), { loader: "ts", target: "es2022", format: "esm" }).code;
  const m = { file, code, decls: new Map(), imports: new Map() };
  modules.set(file, m);
  const before = current;
  current = m;
  for (const n of parseAst(code).body) {
    const d = n.type === "ExportNamedDeclaration" ? n.declaration : n;
    if (n.type === "ImportDeclaration") {
      const from = resolve(dirname(file), n.source.value) + ".ts";
      for (const s of n.specifiers) m.imports.set(s.local.name, { file: from, name: s.imported.name });
    } else if (!d) continue;
    else if (d.type === "FunctionDeclaration") m.decls.set(d.id.name, { kind: "function", name: d.id.name, node: d, module: m });
    else if (d.type === "ClassDeclaration") m.decls.set(d.id.name, readClass(d, m));
    else if (d.type === "VariableDeclaration") for (const v of d.declarations) {
      const init = v.init;
      if (init?.type === "CallExpression" && init.callee.name === "part") m.decls.set(v.id.name, { kind: "part", methods: init.arguments[0].properties, module: m });
      else if (init && /^(Arrow)?FunctionExpression$/.test(init.type)) m.decls.set(v.id.name, { kind: "function", name: v.id.name, node: init, module: m });
      else m.decls.set(v.id.name, { kind: "const", name: v.id.name, node: v, module: m });
    }
  }
  current = before;
  return m;
}
function readClass(d, m) {
  const c = { kind: "class", name: d.id.name, module: m, methods: new Map(), getters: new Map(), setters: new Map(), fields: [], ctor: null };
  for (const x of d.body.body) {
    if (x.type === "PropertyDefinition") c.fields.push(x);
    else if (x.type !== "MethodDefinition" || x.static) stop(x, "class member not supported");
    else if (x.kind === "constructor") c.ctor = x.value;
    else ({ get: c.getters, set: c.setters, method: c.methods })[x.kind].set(x.key.name, { node: x.value, module: m });
  }
  return c;
}
function declOf(name, m = current) {
  if (m.decls.has(name)) return m.decls.get(name);
  const i = m.imports.get(name);
  return i ? declOf(i.name, load(i.file)) : undefined;
}

// ---------------------------------------------------------------- names
const clean = (s) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
class Names {
  constructor(prefix, len) { this.prefix = prefix; this.len = len; this.of = new Map(); this.taken = new Set(); }
  get(text) {
    let n = this.of.get(text);
    if (!n) {
      const base = this.prefix + clean(text).slice(0, this.len);
      n = base;
      for (let i = 2; this.taken.has(n.toLowerCase()); i++) n = `${base}_${i}`; // not told apart by case alone
      this.taken.add(n.toLowerCase());
      this.of.set(text, n);
    }
    return n;
  }
  sorted() { return [...this.of].sort((a, b) => (a[1] < b[1] ? -1 : 1)); }
}
const keys = new Names("k_", 60), strings = new Names("s_", 32), lists = new Names("l_", 32);
/** A C++ string literal: other characters than plain ASCII as bytes, so the compiler's idea of the file doesn't matter. */
const quote = (s) => `"${[...Buffer.from(s, "utf8")].map((b) => (b === 10 ? "\\n" : b === 9 ? "\\t" : b === 34 ? '\\"' : b === 92 ? "\\\\" : b === 63 ? "\\?" : b < 32 || b > 126 ? `\\${b.toString(8).padStart(3, "0")}` : String.fromCharCode(b))).join("")}"`;
const key = (name) => keys.get(name);

// ---------------------------------------------------------------- expressions
// An expression is { c: code, t: "v" (js::V), "n" (double), "b" (bool) or "void", p: 2 (a constant), 1 (only reads) or 0 (may change something) }
const X = (c, t, p) => ({ c, t, p });
const undef = () => X("V()", "v", 2);
const asV = (e) => (e.t === "v" ? e.c : e.t === "void" ? stop(null, "a call without a result is used as a value") : `V(${e.c})`);
const asB = (e) => (e.t === "b" ? e.c : e.t === "n" ? `js::truthy(${e.c})` : `${e.c}.b()`);
const asN = (e) => (e.t === "n" ? e.c : e.t === "b" ? `(${e.c} ? 1.0 : 0.0)` : `${e.c}.n()`);
const plain = (n) => { while (n.type === "ParenthesizedExpression") n = n.expression; return n; };
const isUndef = (n) => (n.type === "UnaryExpression" && n.operator === "void") || (n.type === "Identifier" && n.name === "undefined");
const numLit = (v) => { const s = String(v); return /^-?\d+$/.test(s) ? s + ".0" : s; };

class Retry extends Error {}
/** Translates one function: its own scopes, and what kind of value `return` gives. */
class Fn {
  constructor(loose) {
    this.scopes = [new Map()];
    this.ret = "v";
    this.loose = loose; // variables that turned out not to keep one plain type
    this.n = 0;
  }
  tmp(p) { return `${p}${++this.n}`; }
  scope(f) { this.scopes.push(new Map()); try { return f(); } finally { this.scopes.pop(); } }
  look(name) { for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(name)) return this.scopes[i].get(name); }
  local(name, t, at, fixed) { const v = { c: name + "_", t, at, fixed }; this.scopes[this.scopes.length - 1].set(name, v); return v; }

  val(n) {
    n = plain(n);
    if (n.type === "ConditionalExpression") return `(${this.bool(n.test)} ? ${this.val(n.consequent)} : ${this.val(n.alternate)})`;
    return asV(this.ex(n));
  }
  num(n) {
    n = plain(n);
    if (n.type === "ConditionalExpression") return `(${this.bool(n.test)} ? ${this.num(n.consequent)} : ${this.num(n.alternate)})`;
    if (n.type === "LogicalExpression" && n.operator === "??") {
      const l = this.ex(n.left);
      if (l.t !== "v") return asN(l);
      const r = this.ex(n.right);
      return r.p === 2 ? `js::nnN(${l.c}, ${asN(r)})` : `js::nnN(${l.c}, [&] { return ${asN(r)}; })`;
    }
    return asN(this.ex(n));
  }
  bool(n) {
    n = plain(n);
    if (n.type === "LogicalExpression" && n.operator !== "??") return `(${this.bool(n.left)} ${n.operator} ${this.bool(n.right)})`;
    if (n.type === "UnaryExpression" && n.operator === "!") return `!${this.bool(n.argument)}`;
    if (n.type === "ConditionalExpression") return `(${this.bool(n.test)} ? ${this.bool(n.consequent)} : ${this.bool(n.alternate)})`;
    const e = this.ex(n);
    return e.short ? `js::optB(${e.short.obj}, [&](const V& ${e.short.o}) { return ${asB(e.short.inner)}; })` : asB(e);
  }
  args(list) { return `{${list.map((x) => (x.type === "SpreadElement" ? stop(x, "spread argument not supported here") : this.arg(x))).join(", ")}}`; }
  /** An argument of one of our own functions. */
  arg(n) { return this.isFn(n) ? this.fnValue(plain(n), "&") : this.val(n); }
  isFn(n) { return /^(Arrow)?FunctionExpression$/.test(plain(n).type); }

  ex(n) {
    n = plain(n);
    const f = this[n.type];
    if (!f) stop(n, `${n.type} not supported`);
    return f.call(this, n);
  }
  Literal(n) {
    if (n.regex) stop(n, "regular expression outside replace()");
    if (n.value === null) return X("V::null()", "v", 2);
    if (typeof n.value === "string") return X(strings.get(n.value), "v", 2);
    return typeof n.value === "number" ? X(numLit(n.value), "n", 2) : X(String(n.value), "b", 2);
  }
  ThisExpression() { return X("self", "v", 2); }
  Identifier(n) {
    const v = this.look(n.name);
    if (v?.fn) return X(`V::fn([=](const Args& a) -> V { return ${v.t === "v" ? "" : "V("}${v.c}(a)${v.t === "v" ? "" : ")"}; })`, "v", 1);
    if (v) return X(v.c, v.t, v.fixed ? 2 : 1);
    if (n.name === "undefined") return undef();
    if (n.name === "Infinity") return X("INFINITY", "n", 2);
    if (n.name === "NaN") return X("NAN", "n", 2);
    const d = declOf(n.name);
    if (d?.kind === "const") return X(`${need(d)}()`, "v", 2);
    if (d?.kind === "function") return X(`V::fn([](const Args& a) -> V { return ${need(d)}(a); })`, "v", 2);
    stop(n, `unknown name ${n.name}`);
  }
  TemplateLiteral(n) {
    const parts = [];
    let p = 2;
    n.quasis.forEach((q, i) => {
      if (q.value.cooked) parts.push(quote(q.value.cooked));
      if (i < n.expressions.length) { const e = this.ex(n.expressions[i]); p = Math.min(p, e.p); parts.push(e.t === "b" ? asV(e) : e.c); }
    });
    return X(`js::cat({${parts.join(", ")}})`, "v", Math.min(p, 1));
  }
  ArrayExpression(n) {
    if (!n.elements.some((e) => e?.type === "SpreadElement")) return X(`V::arr({${n.elements.map((e) => this.arg(e)).join(", ")}})`, "v", 1);
    return X("V::arr()" + n.elements.map((e) => (e.type === "SpreadElement" ? `.spread(${this.val(e.argument)})` : `.a(${this.val(e)})`)).join(""), "v", 1);
  }
  ObjectExpression(n) {
    let c = "V::rec()";
    for (const p of n.properties) {
      if (p.type === "SpreadElement") { c += `.spread(${this.val(p.argument)})`; continue; }
      if (p.kind !== "init" || p.method) stop(p, "object member not supported");
      const v = this.isFn(p.value) ? this.fnValue(plain(p.value), "=") : this.val(p.value);
      c += p.computed ? `.pv(${this.val(p.key)}, ${v})` : `.p(${key(p.key.name ?? String(p.key.value))}, ${v})`;
    }
    return X(c, "v", 1);
  }
  ArrowFunctionExpression(n) { return X(this.fnValue(n, "="), "v", 1); }
  SequenceExpression(n) { const l = n.expressions.map((x) => this.ex(x)); const e = l.pop(); return X(`(${l.map((x) => `void(${x.c})`).join(", ")}, ${e.c})`, e.t, 0); }
  ConditionalExpression(n) {
    const a = this.ex(n.consequent), b = this.ex(n.alternate), same = a.t === b.t && a.t !== "void";
    return X(`(${this.bool(n.test)} ? ${same ? a.c : asV(a)} : ${same ? b.c : asV(b)})`, same ? a.t : "v", Math.min(a.p, b.p, 1));
  }
  LogicalExpression(n) {
    const l = this.ex(n.left), r = this.ex(n.right), p = Math.min(l.p, r.p, 1);
    if (n.operator === "??") {
      if (l.t !== "v") return l;
      return X(r.p === 2 ? `${l.c}.nn(${asV(r)})` : `${l.c}.nnV([&] { return ${asV(r)}; })`, "v", p);
    }
    if (l.t === "b" && r.t === "b") return X(`(${l.c} ${n.operator} ${r.c})`, "b", p);
    if (l.t === "b") return X(n.operator === "&&" ? `(${l.c} ? ${asV(r)} : V(false))` : `(${l.c} ? V(true) : ${asV(r)})`, "v", p);
    return X(`${asV(l)}.${n.operator === "&&" ? "andV" : "orV"}([&] { return ${asV(r)}; })`, "v", p);
  }
  UnaryExpression(n) {
    if (n.operator === "void") return undef();
    if (n.operator === "!") return X(`!${this.bool(n.argument)}`, "b", this.ex(n.argument).p && 1);
    const e = this.ex(n.argument);
    if (n.operator === "-") return X(`-${asN(e)}`, "n", e.p);
    if (n.operator === "+") return X(asN(e), "n", e.p);
    stop(n, `${n.operator} not supported`);
  }
  BinaryExpression(n) {
    const op = n.operator, L = plain(n.left), R = plain(n.right);
    if (/^[!=]==?$/.test(op)) {
      const not = op[0] === "!" ? "!" : "";
      if (L.type === "UnaryExpression" && L.operator === "typeof") {
        const is = { string: "isStr", number: "isNum", boolean: "isBool", object: "isObj", function: "isFn", undefined: "isUndef" }[R.value];
        return X(`${not}${this.val(L.argument)}.${is}()`, "b", 1);
      }
      const isNull = (x) => x.type === "Literal" && x.value === null && !x.regex;
      if (op.length === 2 && !isNull(R)) stop(n, "== only with null");
      const l = this.ex(L), r = this.ex(R), p = Math.min(l.p, r.p, 1);
      const [x, k, kn] = l.p === 2 && L.type === "Literal" ? [r, l, L] : [l, r, R];
      let c;
      if (isNull(kn)) c = `${asV(x)}.${op.length === 2 ? "none" : "isNull"}()`;
      else if (isUndef(kn)) c = `${asV(x)}.isUndef()`;
      else if (kn.type === "Literal" && typeof kn.value === "string") c = `${asV(x)}.is(${k.c})`;
      else if (l.t === "n" && r.t === "n") c = l.p + r.p >= 2 ? `(${l.c} == ${r.c})` : `js::NN{${l.c}, ${r.c}}.eq()`;
      else if (l.t === "b" && r.t === "b") c = `(${l.c} == ${r.c})`;
      else if (l.t === "v" && r.t !== "v") c = `${l.c}.${r.t === "n" ? "eqN" : "eqB"}(${r.c})`;
      else if (r.t === "v" && l.t !== "v" && l.p + r.p >= 2) c = `${r.c}.${l.t === "n" ? "eqN" : "eqB"}(${l.c})`;
      else c = `${asV(l)}.eq(${asV(r)})`;
      return X(not + c, "b", p);
    }
    if (op === "in") return X(`${this.val(R)}.hasKey(${this.val(L)})`, "b", 1);
    if (op === "instanceof") { if (R.name !== "Map") stop(n, "instanceof not supported"); return X(`${this.val(L)}.isMap()`, "b", 1); }
    if (op === "+") {
      const l = this.ex(L), r = this.ex(R);
      if (l.t !== "n" || r.t !== "n") return X(`${asV(l)}.add(${asV(r)})`, "v", Math.min(l.p, r.p, 1));
    }
    const l = this.num(L), r = this.num(R), pl = this.ex(L).p, pr = this.ex(R).p, p = Math.min(pl, pr);
    const bits = { "&": "&", "|": "|", "^": "^", "<<": "<<" }[op];
    if (bits) return X(`double(js::i32(${l}) ${bits} js::i32(${r}))`, "n", p);
    const cmp = { "<": "lt", ">": "gt", "<=": "le", ">=": "ge" }[op], name = cmp ?? { "+": "add", "-": "sub", "*": "mul", "/": "div", "%": "mod", "**": "pow" }[op];
    if (!name) stop(n, `${op} not supported`);
    // if one side may change what the other reads, they have to be worked out in order
    if (p === 0 && Math.max(pl, pr) < 2) return X(`js::NN{${l}, ${r}}.${name}()`, cmp ? "b" : "n", p);
    const c = op === "%" ? `std::fmod(${l}, ${r})` : op === "**" ? `std::pow(${l}, ${r})` : `(${l} ${op} ${r})`;
    return X(c, cmp ? "b" : "n", p);
  }

  // properties and calls; in an optional chain (a?.b.c) everything after the ?. is skipped when there is nothing there
  ChainExpression(n) { return this.ex(n.expression); }
  /** The object of a member expression, and whether the chain may already have ended there. */
  object(n) { const e = this.ex(n.object); return { e, opt: n.optional || !!e.chain }; }
  MemberExpression(n) {
    if (n.object.type === "ThisExpression" && !n.computed && cls?.getters.has(n.property.name)) return X(`${need(cls, "get", n.property.name)}(self)`, "v", 1);
    if (n.object.type === "Identifier" && n.object.name === "Math") stop(n, "Math constant not supported");
    const { e, opt } = this.object(n), o = asV(e), p = Math.min(e.p, 1);
    let r;
    if (n.computed) {
      const k = this.ex(n.property);
      // a?.[key]: without an `a` the key isn't worked out at all
      if (opt && plain(n.property).type !== "Identifier" && k.p < 2) {
        const t = this.tmp("o");
        r = X(`js::opt(${o}, [&](const V& ${t}) { return ${t}.at(${k.t === "n" ? k.c : asV(k)}); })`, "v", Math.min(p, k.p));
      } else r = X(opt ? `${o}.oat(${asV(k)})` : `${o}.at(${k.t === "n" ? k.c : asV(k)})`, "v", Math.min(p, k.p));
    } else if (!opt && n.property.name === "length") r = X(`${o}.len()`, "n", p);
    else r = X(`${o}.${opt ? "oget" : "get"}(${key(n.property.name)})`, "v", p);
    if (opt) r.chain = true;
    return r;
  }
  CallExpression(n) {
    const c = plain(n.callee), a = n.arguments;
    if (c.type === "Identifier") {
      const v = this.look(c.name);
      if (v?.fn) return X(`${v.c}(${this.args(a)})`, v.t, 0);
      if (v) return this.optional(n, X(v.c, "v", 1), n.optional, (o) => X(`${o}(${this.args(a)})`, "v", 0));
      if (c.name === "String") return X(`js::toStr(${this.val(a[0])})`, "v", 1);
      if (c.name === "Number") return X(this.num(a[0]), "n", 1);
      if (c.name === "Boolean") return X(this.bool(a[0]), "b", 1);
      const d = declOf(c.name);
      if (d?.kind !== "function") stop(n, `unknown function ${c.name}`);
      if (relative(root, d.module.file) === "src/core/copy.ts") return NATIVE[d.name].call(this, a);
      return X(`${need(d)}(${this.args(a)})`, "v", 0);
    }
    if (c.type !== "MemberExpression") return X(`${this.val(c)}(${this.args(a)})`, "v", 0);
    const name = c.computed ? null : c.property.name;
    if (c.object.type === "Identifier" && !this.look(c.object.name)) {
      const g = this.global(c.object.name, name, a, n);
      if (g) return g;
    }
    if (c.object.type === "ThisExpression" && cls?.methods.has(name)) return X(`${need(cls, "method", name)}(self, ${this.args(a)})`, "v", 0);
    const { e, opt } = this.object(c);
    // a call through a property that may be missing: this.observer?.(line)
    if (n.optional) return this.optional(n, X(`${asV(e)}.${opt ? "oget" : "get"}(${key(name)})`, "v", e.p), true, (o) => X(`${o}(${this.args(a)})`, "v", 0));
    return this.optional(n, X(asV(e), "v", e.p), opt, (o, p) => this.method(o, p, name, a, n));
  }
  optional(n, obj, opt, call) {
    if (!opt) return call(obj.c, obj.p);
    const o = this.tmp("o"), inner = call(o, 1);
    if (inner.t === "void") return X(`js::opt(${obj.c}, [&](const V& ${o}) { ${inner.c}; return V(); })`, "v", 0);
    const r = X(`js::opt(${obj.c}, [&](const V& ${o}) { return ${inner.c}; })`, "v", Math.min(obj.p, inner.p));
    r.chain = true;
    r.short = { obj: obj.c, o, inner };
    return r;
  }
  method(o, p, name, a, n) {
    const regex = a[0] && plain(a[0]).regex;
    const b = name === "replace" && !regex && typeof plain(a[0] ?? {}).value !== "string" ? null : BUILTIN[name];
    const owner = classes().find((c) => c.methods.has(name));
    // nothing here knows the type of what stands before the dot, so a method that shares its name with one of a list or a map would be lost
    if (b && owner && name !== "replace") stop(n, `${owner.name}.${name}() can't be told from the built-in ${name}(): give it another name`);
    if (b) return b.call(this, o, a, p, n);
    if (owner) return X(`${need(owner, "method", name)}(${o}, ${this.args(a)})`, "v", 0);
    if (name === null) return X(`${o}.at(${this.val(plain(n.callee).property)})(${this.args(a)})`, "v", 0);
    if ([Array, String, Map, Set, Number].some((t) => typeof t.prototype[name] === "function")) stop(n, `the runtime has no ${name}()`);
    return X(`${o}.get(${key(name)})(${this.args(a)})`, "v", 0);
  }
  global(obj, name, a, n) {
    const reads = () => Math.min(1, ...a.map((x) => (x.type === "SpreadElement" ? 1 : this.ex(x).p)));
    if (obj === "Math") {
      if (name === "max" || name === "min") {
        const spread = a.some((x) => x.type === "SpreadElement");
        return X(`js::${name}Of(${spread ? this.ArrayExpression({ type: "ArrayExpression", elements: a }).c : `{${a.map((x) => this.num(x)).join(", ")}}`})`, "n", reads());
      }
      const f = { floor: "std::floor", ceil: "std::ceil", trunc: "std::trunc", abs: "std::fabs", round: "js::round", pow: "std::pow", sqrt: "std::sqrt" }[name];
      if (!f) stop(n, `Math.${name} not supported`);
      return X(`${f}(${a.map((x) => this.num(x)).join(", ")})`, "n", reads());
    }
    if (obj === "Object") {
      if (name === "assign") return X(`js::assign(${this.val(a[0])}, ${this.args(a.slice(1))})`, "v", 0);
      const f = { entries: "objEntries", keys: "objKeys", values: "objValues", fromEntries: "fromEntries" }[name];
      if (!f) stop(n, `Object.${name} not supported`);
      return X(`js::${f}(${this.val(a[0])})`, "v", reads());
    }
    if (obj === "Array" && name === "isArray") return X(`${this.val(a[0])}.isArr()`, "b", reads());
    return null;
  }
  NewExpression(n) {
    const c = n.callee.name;
    if (c === "Set" || c === "Map") return X(`V::${c.toLowerCase()}(${n.arguments.map((x) => this.val(x)).join("")})`, "v", 1);
    const d = declOf(c);
    if (d?.kind !== "class") stop(n, `new ${c} not supported`);
    return X(`${need(d, "new")}(${this.args(n.arguments)})`, "v", 0);
  }

  // assignments; `used`: the value of the expression matters
  AssignmentExpression(n) { return this.assign(n, true); }
  UpdateExpression(n) { return this.update(n, true); }
  update(n, used) {
    const by = n.operator === "++" ? "1.0" : "-1.0", t = plain(n.argument);
    if (t.type === "Identifier") {
      const v = this.variable(t);
      if (v.t === "n") return X(n.prefix ? `${n.operator}${v.c}` : `${v.c}${n.operator}`, "n", 0);
      if (used) stop(n, "write this count as a statement of its own");
      return X(`${v.c} = V(${v.c}.n() + ${by})`, "v", 0);
    }
    const o = this.val(t.object);
    if (t.computed) { if (used && !n.prefix) stop(n, "write this count as a statement of its own"); return X(`${o}.incAt(${this.val(t.property)}, ${by})`, "n", 0); }
    return X(`${o}.${n.prefix || !used ? "inc" : "postInc"}(${key(t.property.name)}, ${by})`, "n", 0);
  }
  variable(t) { const v = this.look(t.name); if (!v || v.fn) stop(t, "can't assign to this"); return v; }
  assign(n, used) {
    const op = n.operator.slice(0, -1), t = plain(n.left);
    if (t.type === "ArrayPattern") {
      if (used || op) stop(n, "write this as a statement of its own");
      const from = this.tmp("t");
      return X([`const V ${from} = ${this.val(n.right)}`, ...t.elements.map((e, i) => this.store(e, X(`${from}.at(${i}.0)`, "v", 1)))].join("; "), "void", 0);
    }
    if (op === "" ) return this.isFn(n.right) ? this.store2(t, X(this.fnValue(plain(n.right), "="), "v", 1), used) : this.store2(t, this.typed(t, n.right), used);
    if (t.type === "Identifier") {
      const v = this.variable(t);
      if (op === "??" || op === "||") {
        if (v.t !== "v") this.loosen(v);
        const c = `if (${op === "??" ? `${v.c}.none()` : `!${v.c}.b()`}) ${v.c} = ${this.val(n.right)}`;
        return used ? X(`[&]() -> V { ${c}; return ${v.c}; }()`, "v", 0) : X(c, "void", 0);
      }
      const r = this.arith(op, X(v.c, v.t, 1), n.right, n);
      return this.store2(t, r, used);
    }
    const k = t.computed ? this.val(t.property) : key(t.property.name), at = t.computed ? "At" : "", o = this.val(t.object);
    if (op === "??") return X(`${o}.nnUpd${at}(${k}, [&] { return ${this.val(n.right)}; })`, "v", 0);
    if (op === "||") return X(`${o}.orUpd${at}(${k}, [&] { return ${this.val(n.right)}; })`, "v", 0);
    const old = this.tmp("old");
    return X(`${o}.upd${at}(${k}, [&](const V& ${old}) { return ${asV(this.arith(op, X(old, "v", 1), n.right, n))}; })`, "v", 0);
  }
  arith(op, l, right, n) {
    const r = this.ex(right);
    if (op === "+" && (l.t !== "n" || r.t !== "n")) return X(`${asV(l)}.add(${asV(r)})`, "v", 0);
    if (!"+-*/".includes(op)) stop(n, `${op}= not supported`);
    return X(`${asN(l)} ${op} ${this.num(right)}`, "n", 0);
  }
  /** The value for a target, kept a plain number or bool when the variable is one. */
  typed(t, n) { const v = t.type === "Identifier" ? this.variable(t) : null; return v?.t === "v" || !v ? X(this.val(n), "v", 0) : this.ex(n); }
  loosen(v) { this.loose.add(v.at); throw new Retry(); }
  store(t, e) { return this.store2(plain(t), e, false).c; }
  store2(t, e, used) {
    if (t.type === "Identifier") {
      const v = this.variable(t);
      if (v.t !== e.t && v.t !== "v") this.loosen(v);
      return X(used ? `(${v.c} = ${v.t === "v" ? asV(e) : e.c})` : `${v.c} = ${v.t === "v" ? asV(e) : e.c}`, v.t, 0);
    }
    if (t.type !== "MemberExpression") stop(t, "can't assign to this");
    if (t.computed) return X(`${this.val(t.object)}.${used ? "setAt" : "putAt"}(${this.val(t.property)}, ${asV(e)})`, "v", 0);
    const set = t.object.type === "ThisExpression" && cls?.setters.has(t.property.name);
    if (set && !used) return X(`${need(cls, "set", t.property.name)}(self, ${asV(e)})`, "void", 0);
    return X(`${this.val(t.object)}.${used ? "set" : "put"}(${key(t.property.name)}, ${asV(e)})`, used ? "v" : "void", 0);
  }

  // ---------------------------------------------------------------- functions inside functions
  /** Runs f with its own scope and kind of result. */
  inner(ret, f) { const before = this.ret; this.ret = ret; try { return this.scope(f); } finally { this.ret = before; } }
  body(n, ret) {
    if (n.body.type === "BlockStatement") {
      const s = this.stmts(n.body.body);
      return ret === "void" ? s : `${s} return ${ret === "b" ? "false" : ret === "n" ? "NAN" : "V()"};`;
    }
    if (ret === "void") { const e = plain(n.body); return this.effect(e) + ";"; }
    return `return ${ret === "b" ? this.bool(n.body) : ret === "n" ? this.num(n.body) : this.isFn(n.body) ? this.fnValue(plain(n.body), "=") : this.val(n.body)};`;
  }
  /** Takes the parameters out of `a`. */
  params(n) {
    const writes = written(n.body);
    return n.params.map((p, i) => {
      const from = `a[${i}]`;
      if (p.type === "Identifier") { const v = this.local(p.name, "v", p.start, !writes.has(p.name)); return `${writes.has(p.name) ? "V" : "const V&"} ${v.c} = ${from};`; }
      if (p.type === "AssignmentPattern" && p.left.type === "Identifier") {
        const d = this.val(p.right), v = this.local(p.left.name, "v", p.start, !writes.has(p.left.name));
        return `${writes.has(p.left.name) ? "" : "const "}V ${v.c} = ${from}.isUndef() ? ${d} : ${from};`;
      }
      return this.bind(p, from, true);
    }).join(" ");
  }
  /**
   * What a function that may be stored takes along: its own copy of everything around it (each turn of a loop has its own
   * variables), and a reference to what still changes. how "&": it runs while this function does; "=": perhaps later.
   */
  takes(n, how) {
    const shared = [...used(n)].map((name) => [name, this.look(name)]).filter(([, v]) => v && !v.fixed);
    if (how === "=") for (const name of used(n)) { const v = this.look(name); if (v && (v.fn || !v.fixed)) stop(n, `a function that is kept uses ${name}, which changes or is itself a local function`); }
    return ["=", ...new Set(shared.map(([, v]) => `&${v.c}`))].join(", ");
  }
  /** A function as a value. */
  fnValue(n, how) {
    return `V::fn([${this.takes(n, how)}](const Args& a) -> V { ${this.inner("v", () => { const p = this.params(n); return `${p} ${this.body(n, "v")}`; })} })`;
  }
  /** A function given to an array method: a C++ one with plain parameters. */
  callback(n, ret, names = ["x", "i"]) {
    n = plain(n);
    const type = { b: "bool", n: "double", v: "V", void: "void" }[ret];
    if (n.type === "Identifier") {
      const l = names.map((x) => this.tmp(x)), head = `[&](${l.map((x) => `const V& ${x}`).join(", ")}) -> ${type}`;
      const give = (e) => ret === "void" ? `${head} { ${e.c}; }` : `${head} { return ${ret === "b" ? asB(e) : ret === "n" ? asN(e) : asV(e)}; }`;
      if (n.name === "String") return give(X(`js::toStr(${l[0]})`, "v", 1));
      if (n.name === "Boolean") return give(X(l[0], "v", 1));
      const v = this.look(n.name), d = v ? null : declOf(n.name);
      if (v?.fn) return give(X(`${v.c}({${l.join(", ")}})`, v.t, 0));
      if (v) return give(X(`${v.c}({${l.join(", ")}})`, "v", 0));
      if (d?.kind === "function") return give(X(`${need(d)}({${l.join(", ")}})`, "v", 0));
      stop(n, "unknown function");
    }
    if (!this.isFn(n)) stop(n, "function expected");
    return this.inner(ret, () => {
      const writes = written(n.body), ps = [];
      let first = "";
      names.forEach((x, i) => {
        const p = n.params[i];
        if (!p) ps.push("const V&");
        else if (p.type === "Identifier") { const w = writes.has(p.name), v = this.local(p.name, "v", p.start, !w); ps.push(`${w ? "V" : "const V&"} ${v.c}`); }
        else { const t = this.tmp("p"); ps.push(`const V& ${t}`); first += this.bind(p, t, true) + " "; }
      });
      return `[&](${ps.join(", ")}) -> ${type} { ${first}${this.body(n, ret)} }`;
    });
  }
  /** Declares the variables of a pattern. */
  bind(p, from, fixed) {
    const cv = fixed ? "const V" : "V";
    if (p.type === "Identifier") return `${cv} ${this.local(p.name, "v", p.start, fixed).c} = ${from};`;
    if (p.type === "AssignmentPattern") {
      const t = this.tmp("t");
      return `const V ${t} = ${from}; ` + this.bind(p.left, `${t}.isUndef() ? ${this.val(p.right)} : ${t}`, fixed);
    }
    const out = [];
    let o = from;
    if (!/^[A-Za-z_]\w*$/.test(from)) { o = this.tmp("t"); out.push(`const V ${o} = ${from};`); }
    if (p.type === "ArrayPattern") p.elements.forEach((e, i) => { if (e) out.push(e.type === "RestElement" ? this.bind(e.argument, `${o}.slice(${i}.0)`, fixed) : this.bind(e, `${o}.at(${i}.0)`, fixed)); });
    else if (p.type === "ObjectPattern") for (const x of p.properties) {
      if (x.type === "RestElement") { out.push(this.bind(x.argument, `js::without(${o}, {${p.properties.filter((y) => y !== x).map((y) => key(y.key.name ?? y.key.value)).join(", ")}})`, fixed)); continue; }
      if (x.type !== "Property" || x.computed) stop(x, "pattern not supported");
      out.push(this.bind(x.value, `${o}.get(${key(x.key.name ?? x.key.value)})`, fixed));
    } else stop(p, "pattern not supported");
    return out.join(" ");
  }

  // ---------------------------------------------------------------- statements
  stmts(list) { return this.scope(() => list.map((s) => this.st(s)).join("\n")); }
  block(n) { return n.type === "BlockStatement" ? `{\n${this.stmts(n.body)}\n}` : `{ ${this.scope(() => this.st(n))} }`; }
  /** An expression whose value isn't used. */
  effect(n) {
    n = plain(n);
    if (n.type === "AssignmentExpression") return this.assign(n, false).c;
    if (n.type === "UpdateExpression") return this.update(n, false).c;
    if (n.type === "ConditionalExpression") return `if (${this.bool(n.test)}) { ${this.effect(n.consequent)}; } else { ${this.effect(n.alternate)}; }`;
    if (n.type === "LogicalExpression" && n.operator !== "??") return `if (${n.operator === "&&" ? "" : "!"}${this.bool(n.left)}) { ${this.effect(n.right)}; }`;
    return this.ex(n).c;
  }
  st(s) {
    switch (s.type) {
      case "ExpressionStatement": return this.effect(s.expression) + ";";
      case "BlockStatement": return this.block(s);
      case "EmptyStatement": return "";
      case "IfStatement": return `if (${this.bool(s.test)}) ${this.block(s.consequent)}${s.alternate ? ` else ${s.alternate.type === "IfStatement" ? this.st(s.alternate) : this.block(s.alternate)}` : ""}`;
      case "ReturnStatement": {
        const r = this.ret, a = s.argument;
        if (!a) return r === "void" ? "return;" : `return ${r === "b" ? "false" : r === "n" ? "NAN" : "V()"};`;
        if (r === "void") return `{ ${this.effect(a)}; return; }`;
        return `return ${r === "b" ? this.bool(a) : r === "n" ? this.num(a) : this.isFn(a) ? this.fnValue(plain(a), "=") : this.val(a)};`;
      }
      case "BreakStatement": case "ContinueStatement": if (s.label) stop(s, "labels not supported"); return s.type === "BreakStatement" ? "break;" : "continue;";
      case "ThrowStatement": if (s.argument.type !== "NewExpression") stop(s, "throw something else"); return `js::fail(${this.val(s.argument.arguments[0])});`;
      case "WhileStatement": return `while (${this.bool(s.test)}) ${this.block(s.body)}`;
      case "VariableDeclaration": return this.declare(s);
      case "ForStatement": return this.scope(() => {
        const init = !s.init ? "" : s.init.type === "VariableDeclaration" ? this.declare(s.init) : this.effect(s.init) + ";";
        return `{ ${init} for (; ${s.test ? this.bool(s.test) : ""}; ${s.update ? this.effect(s.update) : ""}) ${this.block(s.body)} }`;
      });
      case "ForOfStatement": return this.scope(() => this.forOf(s));
      case "TryStatement":
        if (s.handler) stop(s, "catch not supported");
        return `{ const auto ${this.tmp("end")} = js::finally([&] ${this.block(s.finalizer)});\n${this.stmts(s.block.body)}\n}`;
      case "SwitchStatement": return this.switch(s);
      default: stop(s, `${s.type} not supported`);
    }
  }
  declare(s) {
    const writes = s.kind === "const" ? new Set() : written(this.root);
    return s.declarations.map((d) => {
      const fixed = !writes.size || (d.id.type === "Identifier" && !writes.has(d.id.name));
      if (d.id.type !== "Identifier") return this.bind(d.id, this.val(d.init), fixed);
      if (d.init && this.isFn(d.init)) return this.localFn(d.id.name, plain(d.init));
      const e = d.init ? this.ex(d.init) : undef();
      if (e.t === "void") stop(d, "this has no value");
      const plainType = e.t !== "v" && !this.loose.has(d.start);
      const c = plainType ? e.c : d.init ? this.val(d.init) : null;
      const v = this.local(d.id.name, plainType ? e.t : "v", d.start, fixed);
      return `${fixed ? "const " : ""}${plainType ? (e.t === "n" ? "double" : "bool") : "V"} ${v.c}${c ? ` = ${c}` : ""};`;
    }).join(" ");
  }
  localFn(name, n) {
    const self = used(n).has(name), v = this.local(name, "v", n.start, true);
    v.fn = true;
    const take = !self && asValue(this.root).has(name) ? this.takes(n, "&") : "&";
    const make = (ret) => this.inner(ret, () => { const p = this.params(n); return `${p} ${this.body(n, ret)}`; });
    if (self) return `std::function<V(const Args&)> ${v.c}; ${v.c} = [&](const Args& a) -> V { ${make("v")} };`;
    if (n.body.type !== "BlockStatement") { const t = this.inner("v", () => { this.params(n); return this.ex(n.body).t; }); if (t !== "void") v.t = t; }
    const ret = v.t;
    return `const auto ${v.c} = [${take}](const Args& a) -> ${{ v: "V", n: "double", b: "bool" }[ret]} { ${make(ret)} };`;
  }
  forOf(s) {
    const it = this.tmp("it"), r = plain(s.right), c = r.type === "CallExpression" && r.callee.type === "MemberExpression" ? r.callee : null;
    let over = null;
    if (c && !c.optional && c.object.name === "Object" && c.property.name === "entries") over = `${this.val(r.arguments[0])}, js::Iter::Props`;
    else if (c && !c.optional && !r.arguments.length && /^(keys|values|entries)$/.test(c.property.name)) over = `${this.val(c.object)}, js::Iter::${{ keys: "Keys", values: "Values", entries: "Entries" }[c.property.name]}`;
    else over = this.val(r);
    const d = s.left.declarations[0].id, fixed = s.left.kind === "const" || !written(s.body).has(d.name);
    const first = d.type === "ArrayPattern"
      ? d.elements.map((e, i) => (e ? this.bind(e, `${it}.at(${i})`, fixed) : "")).join(" ")
      : this.bind(d, `${it}.value()`, fixed);
    const body = s.body.type === "BlockStatement" ? this.stmts(s.body.body) : this.scope(() => this.st(s.body));
    return `for (js::Iter ${it}(${over}); ${it}.next();) { ${first}\n${body}\n}`;
  }
  switch(s) {
    const names = [];
    let none = -1; // the case for undefined
    for (const c of s.cases) if (c.test) {
      if (isUndef(c.test)) none = names.length;
      else if (typeof c.test.value !== "string") stop(c, "only strings as cases");
      names.push(c.test.value ?? "");
    }
    const t = this.tmp("cases"), on = this.tmp("on");
    let i = 0;
    const body = this.scope(() => s.cases.map((c) => {
      const label = c.test ? `case ${i++}:` : "default:";
      return c.consequent.length ? `${label} {\n${this.stmts(c.consequent)}\n}` : label;
    }).join("\n"));
    return `{ static const js::Cases ${t}{${names.map(quote).join(", ")}};\nconst V ${on} = ${this.val(s.discriminant)};\nswitch (${none < 0 ? "" : `${on}.isUndef() ? ${none} : `}${t}.of(${on})) {\n${body}\n} }`;
  }
}

/** The names a piece of code assigns to. */
const writtenCache = new WeakMap(), usedCache = new WeakMap();
function names(n, cache, pick) {
  if (cache.has(n)) return cache.get(n);
  const out = new Set();
  const walk = (x) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) { x.forEach(walk); return; }
    pick(x, out);
    for (const k in x) if (k !== "type" && k !== "start" && k !== "end") walk(x[k]);
  };
  walk(n);
  cache.set(n, out);
  return out;
}
/** The names used other than to call them. */
const valueCache = new WeakMap();
const asValue = (n) => {
  if (valueCache.has(n)) return valueCache.get(n);
  const out = new Set(), walk = (x, up, at) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) { x.forEach((y) => walk(y, up, at)); return; }
    if (x.type === "Identifier" && !(up?.type === "CallExpression" && at === "callee") && !(up?.type === "VariableDeclarator" && at === "id")) out.add(x.name);
    for (const k in x) if (k !== "type" && k !== "start" && k !== "end") walk(x[k], x, k);
  };
  walk(n);
  valueCache.set(n, out);
  return out;
};
const written = (n) => names(n, writtenCache, (x, out) => {
  const t = x.type === "AssignmentExpression" ? x.left : x.type === "UpdateExpression" ? x.argument : null;
  if (t?.type === "Identifier") out.add(t.name);
  if (t?.type === "ArrayPattern") for (const e of t.elements) if (e?.type === "Identifier") out.add(e.name);
});
const used = (n) => names(n, usedCache, (x, out) => { if (x.type === "Identifier") out.add(x.name); });

/** The functions of src/core/copy.ts: the runtime has its own. */
const NATIVE = {
  copyTree(a) { return X(`js::copyTree(${this.val(a[0])}, ${this.val(a[1])})`, "v", 0); },
  scratch(a) { return X(`js::scratch([&]() -> double { return ${this.num(a[0].body)}; })`, "n", 0); },
};

// methods of arrays, strings, maps and sets: (object, arguments, how pure the object is, node)
const reads = (self, p, a) => Math.min(p, 1, ...a.map((x) => (self.isFn(x) ? 0 : self.ex(x).p)));
const cb = (name, ret, t) => function (o, a) { return X(`${o}.${name}(${this.callback(a[0], ret)})`, t, 0); };
const simple = (name, t, how = "val") => function (o, a, p) {
  if (a.filter((x) => this.ex(x).p === 0).length > 1) stop(a[0], "the order of these arguments matters");
  return X(`${o}.${name}(${a.map((x) => this[how](x)).join(", ")})`, t, reads(this, p, a));
};
const changes = (name, t, how) => { const f = simple(name, t, how); return function (...x) { return { ...f.apply(this, x), p: 0 }; }; };
const BUILTIN = {
  some: cb("some", "b", "b"), every: cb("every", "b", "b"), find: cb("find", "b", "v"), findIndex: cb("findIndex", "b", "n"), filter: cb("filter", "b", "v"),
  map: cb("mapV", "v", "v"), flatMap: cb("flatMap", "v", "v"), forEach: cb("forEach", "void", "void"),
  reduce(o, a) { return X(`${o}.reduce(${this.callback(a[0], "v", ["acc", "x", "i"])}, ${this.val(a[1])})`, "v", 0); },
  sort(o, a) { return a.length ? X(`${o}.sort(${this.callback(a[0], "n", ["x", "y"])})`, "v", 0) : X(`${o}.sortText()`, "v", 0); },
  push(o, a) { return a.length === 1 && a[0].type === "SpreadElement" ? X(`${o}.spread(${this.val(a[0].argument)})`, "void", 0) : X(`${o}.push(${this.args(a)})`, "n", 0); },
  unshift(o, a) { return X(`${o}.unshift(${this.args(a)})`, "n", 0); },
  splice(o, a) { return X(`${o}.splice(${this.args(a)})`, "v", 0); },
  pop: changes("pop", "v"), shift: changes("shift", "v"), reverse: changes("reverse", "v"),
  includes(o, a, p, n) {
    // a list written out right there is made once
    const l = plain(plain(n.callee).object);
    if (l.type === "ArrayExpression" && l.elements.every((e) => e.type === "Literal")) o = constList(l);
    return simple("includes", "b").call(this, o, a, p);
  },
  indexOf: simple("indexOf", "n"), lastIndexOf: simple("lastIndexOf", "n"), join: simple("join", "v"), slice: simple("slice", "v", "num"),
  concat: simple("concat", "v"), flat: simple("flat", "v"),
  keys: simple("keys", "v"), values: simple("values", "v"), entries: simple("entries", "v"),
  replaceAll: simple("replaceAll", "v"), startsWith: simple("startsWith", "b"), endsWith: simple("endsWith", "b"), toLowerCase: simple("lower", "v"), toUpperCase: simple("upper", "v"),
  replace(o, a, p) {
    const x = plain(a[0]), to = this.val(a[1]);
    if (!x.regex) return X(`${o}.replaceFirst(${this.val(x)}, ${to})`, "v", Math.min(p, 1));
    const words = x.regex.pattern.split("|").map((w) => w.replace(/\\([{}])/g, "$1"));
    if (words.some((w) => !/^\{\w+\}$/.test(w))) stop(x, "only {word} in regular expressions");
    return X(o + words.map((w) => `.${x.regex.flags === "g" ? "replaceAll" : "replaceFirst"}(${strings.get(w)}, ${to})`).join(""), "v", Math.min(p, 1));
  },
  get: simple("mGet", "v"), has: simple("has", "b"), delete: changes("del", "b"), add: changes("add1", "v"), clear: changes("clear", "void"),
  set(o, a) { return X(`${o}.mSet(${a.map((x) => this.val(x)).join(", ")})`, "v", 0); },
};

// ---------------------------------------------------------------- what to translate
const done = new Map(), queue = [];
const classes = () => { const l = []; for (const m of modules.values()) for (const d of m.decls.values()) if (d.kind === "class" && CLASSES.includes(d.name)) l.push(d); return l; };
let cls = null; // the class whose method is being translated
/** Makes sure something gets translated, and gives its C++ name. */
function need(d, part, name) {
  const c = d.kind === "const" ? `c_${d.name}` : d.kind === "function" ? `f_${d.name}` : `${d.name}_${part === "method" ? name : part === "new" ? "new" : `${part}_${name}`}`;
  const at = done.get(c);
  if (at && at.d !== d) stop(null, `two things are called ${c}`);
  if (!at) { const x = { c, d, part, name }; done.set(c, x); queue.push(x); }
  return c;
}
const listDefs = new Map();
function constList(n) {
  const text = JSON.stringify(n.elements.map((e) => e.value)), name = lists.get(text);
  if (!listDefs.has(name)) listDefs.set(name, `V::arr({${n.elements.map((e) => asV(new Fn(new Set()).Literal(e))).join(", ")}})`);
  return `${name}()`;
}
/** Translates one function, again with looser types if a variable didn't keep a plain one. */
function translate(node, extra, make) {
  const loose = new Set();
  for (let i = 0; i < 200; i++) {
    const f = new Fn(loose);
    f.root = node;
    try { return make(f); } catch (e) { if (!(e instanceof Retry)) throw e; }
  }
  stop(node, "can't settle the types");
}
const KEEP = "js::UseHeap keep(js::permanentHeap()); ";
function emit(x) {
  const { d, part, name, c } = x;
  const fnCode = (node, head) => translate(node, null, (f) => {
    const p = f.inner("v", () => { const ps = f.params(node); return `${ps}\n${f.body(node, "v")}`; });
    return `${head} {\n${p}\n}`;
  });
  if (d.kind === "function") { current = d.module; cls = null; x.sig = `V ${c}(const Args& a)`; return fnCode(d.node, x.sig); }
  if (d.kind === "const") {
    current = d.module; cls = null;
    x.sig = `const V& ${c}()`;
    return `${x.sig} { static const V v = [] { ${KEEP}return ${translate(d.node, null, (f) => f.val(d.node.init))}; }(); return v; }`;
  }
  cls = d;
  if (part === "new") {
    current = d.module;
    x.sig = `V ${c}(const Args& a)`;
    const access = [...new Set([...d.getters.keys(), ...d.setters.keys()])].map((n) =>
      `static const js::Access a_${n}{${d.getters.has(n) ? need(d, "get", n) : "nullptr"}, ${d.setters.has(n) ? need(d, "set", n) : "nullptr"}};`);
    const list = [...new Set([...d.getters.keys(), ...d.setters.keys()])].map((n) => `{${key(n)}, &a_${n}}`);
    const fields = d.fields.map((p) => translate(p, null, (f) => `self.put(${key(p.key.name)}, ${p.value ? (f.isFn(p.value) ? f.fnValue(plain(p.value), "=") : f.val(p.value)) : "V()"});`));
    const body = d.ctor ? translate(d.ctor, null, (f) => f.inner("void", () => `${f.params(d.ctor)}\n${f.body(d.ctor, "void")}`)) : "";
    return `${x.sig} {\n${access.join("\n")}\nstatic const js::Class cls{${list.join(", ")}};\nconst V self = V::obj(cls);\n${fields.join("\n")}\n${body}\nreturn self;\n}`;
  }
  const m = (part === "get" ? d.getters : part === "set" ? d.setters : d.methods).get(name);
  current = m.module;
  if (part === "get") { x.sig = `V ${c}(const V& self)`; return fnCode(m.node, x.sig); }
  if (part === "set") {
    x.sig = `void ${c}(const V& self, const V& v)`;
    return translate(m.node, null, (f) => f.inner("void", () => { const v = f.local(m.node.params[0].name, "v", 0, true); return `${x.sig} {\nconst V& ${v.c} = v;\n${f.body(m.node, "void")}\n}`; }));
  }
  x.sig = `V ${c}(const V& self, const Args& a)`;
  return fnCode(m.node, x.sig);
}

/** Indents by braces; the translation itself doesn't care about layout. */
function layout(code) {
  let depth = 0;
  return code.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const bare = l.replace(/"(\\.|[^"\\])*"/g, ""), close = bare.match(/^[})\];,]+/)?.[0].replace(/[^}]/g, "").length ?? 0;
    const line = "  ".repeat(Math.max(0, depth - close)) + l;
    depth += (bare.match(/\{/g)?.length ?? 0) - (bare.match(/\}/g)?.length ?? 0);
    return line;
  }).join("\n");
}

function generate() {
  const battle = load(join(root, "src", "battle", "battle.ts"));
  const Battle = battle.decls.get("Battle");
  for (const f of readdirSync(join(root, "src", "battle")).sort()) {
    if (!f.endsWith(".ts") || f === "types.ts") continue;
    const m = load(join(root, "src", "battle", f));
    for (const d of m.decls.values()) if (d.kind === "part") for (const p of d.methods) {
      current = m;
      if (!p.method && p.value.type !== "FunctionExpression") stop(p, "only methods in part()");
      if (Battle.methods.has(p.key.name)) stop(p, `two methods are called ${p.key.name}`);
      Battle.methods.set(p.key.name, { node: p.value, module: m });
    }
  }
  for (const [f, name] of ROOTS) need(load(join(root, f)).decls.get(name));
  need(declOf("GameData", load(join(root, "src/core/data.ts"))), "new");
  for (const c of classes()) if (c.name === "Battle" || c.name === "BattleCreature") {
    need(c, "new");
    for (const n of c.methods.keys()) need(c, "method", n);
  }
  const files = new Map();
  while (queue.length) {
    const x = queue.shift(), code = emit(x), m = x.part === "method" ? x.d.methods.get(x.name).module : x.d.module;
    const f = `${m.file.includes("/battle/") ? "battle" : "core"}_${m.file.split("/").pop().replace(".ts", "")}.cpp`;
    if (!files.has(f)) files.set(f, []);
    files.get(f).push({ at: x.part === "method" || x.part === "get" || x.part === "set" ? 1 : 0, code });
  }
  const NOTE = "// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.\n";
  const out = new Map();
  const sigs = [...done.values()].map((x) => x.sig + ";").sort();
  out.set("names.h", `${NOTE}#pragma once

#include "ashveil/js.h"

// what the translation leaves behind on purpose
#if defined(__clang__)
#pragma clang diagnostic ignored "-Wunused-parameter"
#pragma clang diagnostic ignored "-Wunused-variable"
#pragma clang diagnostic ignored "-Wunused-value"
#pragma clang diagnostic ignored "-Wunused-lambda-capture"
#pragma clang diagnostic ignored "-Wshadow"
#pragma clang diagnostic ignored "-Wparentheses-equality"
#elif defined(__GNUC__)
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wunused-variable"
#pragma GCC diagnostic ignored "-Wunused-but-set-variable"
#pragma GCC diagnostic ignored "-Wunused-value"
#pragma GCC diagnostic ignored "-Wshadow"
#elif defined(_MSC_VER)
#pragma warning(disable : 4100 4101 4189 4456 4457 4458 4459 4702 4552 4553 4834)
#endif

namespace ashveil {
namespace gen {
using js::Args;
using js::V;

// property names
${keys.sorted().map(([, n]) => `extern const js::Key ${n};`).join("\n")}
// texts
${strings.sorted().map(([, n]) => `extern const V ${n};`).join("\n")}
// lists written out in a condition
${[...listDefs.keys()].sort().map((n) => `const V& ${n}();`).join("\n")}

${sigs.join("\n")}
}  // namespace gen
}  // namespace ashveil
`);
  out.set("names.cpp", `${NOTE}#include "names.h"

namespace ashveil {
namespace gen {
${keys.sorted().map(([t, n]) => `const js::Key ${n} = js::key(${quote(t)});`).join("\n")}
${strings.sorted().map(([t, n]) => `const V ${n} = V::lit(${quote(t)});`).join("\n")}
${[...listDefs].sort().map(([n, c]) => `const V& ${n}() { static const V v = [] { ${KEEP}return ${c}; }(); return v; }`).join("\n")}
}  // namespace gen
}  // namespace ashveil
`);
  for (const [f, l] of files) out.set(f, `${NOTE}#include "names.h"

namespace ashveil {
namespace gen {
${l.sort((a, b) => a.at - b.at).map((x) => layout(x.code)).join("\n\n")}
}  // namespace gen
}  // namespace ashveil
`);
  return out;
}

const files = generate();
const check = process.argv.includes("--check");
let stale = 0;
if (!check) mkdirSync(OUT, { recursive: true });
for (const [f, text] of files) {
  const p = join(OUT, f);
  if (existsSync(p) && readFileSync(p, "utf8") === text) continue;
  stale++;
  if (check) console.error(`out of date: cpp/src/generated/${f}`); else writeFileSync(p, text);
}
if (existsSync(OUT)) for (const f of readdirSync(OUT)) if (!files.has(f)) {
  stale++;
  if (check) console.error(`no longer needed: cpp/src/generated/${f}`); else unlinkSync(join(OUT, f));
}
if (check && stale) { console.error("Run: npm run cpp:generate"); process.exit(1); }
console.log(stale && !check ? `Updated ${stale} file(s) in cpp/src/generated.` : "The generated C++ is up to date.");
