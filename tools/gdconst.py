"""Evaluate top-level `const` declarations of decompiled GDScript files into JSON-safe Python values.

No game code is executed: this is a small expression parser/evaluator for the subset GDScript
constants use (literals, dicts, arrays, Vector/Color constructors, references to other constants,
arithmetic). Anything it cannot evaluate becomes the string "<expr: ...>" so nothing is silently lost.
"""
import math
import re
from typing import ClassVar

TOKEN = re.compile(r"""
 (?P<ws>[ \t\r\n\\]+|\#[^\n]*)
|(?P<num>0x[0-9a-fA-F_]+|0b[01_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)
|(?P<str>[&^]?(?:\"\"\"[\s\S]*?\"\"\"|\"(?:\\.|[^\"\\\n])*\"|'(?:\\.|[^'\\\n])*'))
|(?P<name>[A-Za-z_]\w*)
|(?P<op>\*\*|<<|>>|==|!=|<=|>=|&&|\|\||[-+*/%<>(){}\[\],:.=!&|^~])
""", re.X)

KEYWORDS = {"true": True, "false": False, "null": None, "PI": math.pi, "TAU": math.tau,
            "INF": math.inf, "NAN": math.nan}
CTORS = {"Vector2", "Vector2i", "Vector3", "Vector3i", "Vector4", "Vector4i", "Rect2", "Rect2i"}


class UnresolvedError(Exception):
    pass


def unescape(s):
    return re.sub(r"\\(u[0-9a-fA-F]{4}|.)", lambda m: chr(int(m.group(1)[1:], 16)) if m.group(1)[0] == "u"
                  else {"n": "\n", "t": "\t", "r": "\r", "\\": "\\", '"': '"', "'": "'"}.get(m.group(1), m.group(1)), s)


def tokenize(src):
    out, pos = [], 0
    while pos < len(src):
        m = TOKEN.match(src, pos)
        if not m:
            raise SyntaxError(f"bad char {src[pos]!r} at {pos}")
        pos = m.end()
        kind = m.lastgroup
        if kind != "ws":
            out.append((kind, m.group()))
    out.append(("end", ""))
    return out


class Parser:
    """Pratt parser producing a tiny AST of tuples."""

    BIN: ClassVar[dict[str, int]] = {"or": 1, "||": 1, "and": 2, "&&": 2, "in": 4, "==": 4, "!=": 4, "<": 4, ">": 4, "<=": 4, ">=": 4,
           "|": 5, "^": 6, "&": 7, "<<": 8, ">>": 8, "+": 9, "-": 9, "*": 10, "/": 10, "%": 10, "**": 12}

    def __init__(self, toks):
        self.t, self.i = toks, 0

    def peek(self):
        return self.t[self.i]

    def take(self, val=None):
        tok = self.t[self.i]
        if val is not None and tok[1] != val:
            raise SyntaxError(f"expected {val!r}, got {tok[1]!r}")
        self.i += 1
        return tok

    def expr(self, prec=0):
        left = self.unary()
        while True:
            kind, val = self.peek()
            if val == "if" and prec == 0:  # ternary: a if c else b
                self.take()
                cond = self.expr(1)
                self.take("else")
                left = ("tern", cond, left, self.expr(0))
                continue
            if val == "not" and self.t[self.i + 1][1] == "in" and prec < 4:
                self.take()
                self.take()
                left = ("un", "not", ("bin", "in", left, self.expr(5)))
                continue
            p = self.BIN.get(val) if kind in ("op", "name") else None
            if p is None or p <= prec:
                return left
            self.take()
            left = ("bin", val, left, self.expr(p - 1 if val == "**" else p))

    def unary(self):
        _kind, val = self.peek()
        if val in ("-", "+", "~", "!") or val == "not":
            self.take()
            return ("un", val, self.expr(11 if val != "not" else 3))
        return self.postfix(self.atom())

    def postfix(self, node):
        while True:
            val = self.peek()[1]
            if val == ".":
                self.take()
                node = ("attr", node, self.take()[1])
            elif val == "(":
                self.take()
                node = ("call", node, self.seq(")"))
            elif val == "[":
                self.take()
                idx = self.expr()
                self.take("]")
                node = ("idx", node, idx)
            elif val == "as":
                self.take()
                self.take()
            else:
                return node

    def seq(self, close):
        items = []
        while self.peek()[1] != close:
            items.append(self.expr())
            if self.peek()[1] == ",":
                self.take()
        self.take(close)
        return items

    @staticmethod
    def leaf(kind, val):
        """A number, string or name token as a node (None for punctuation)."""
        if kind == "num":
            v = val.replace("_", "")
            if v.startswith(("0x", "0b")):
                return ("lit", int(v, 0))
            return ("lit", float(v) if any(c in v for c in ".eE") else int(v))
        if kind == "str":
            body = val.lstrip("&^")
            body = body[3:-3] if body.startswith('"""') else body[1:-1]
            return ("lit", unescape(body))
        if kind == "name":
            return ("lit", KEYWORDS[val]) if val in KEYWORDS else ("name", val)
        return None

    def dict_pairs(self):
        pairs = []
        while self.peek()[1] != "}":
            if self.peek()[0] == "name" and self.t[self.i + 1][1] == "=":  # Lua-style {key = v}
                k = ("lit", self.take()[1])
                self.take()
            else:
                k = self.expr()
                self.take(":")
            pairs.append((k, self.expr()))
            if self.peek()[1] == ",":
                self.take()
        self.take("}")
        return ("dict", pairs)

    def atom(self):
        kind, val = self.take()
        node = self.leaf(kind, val)
        if node is not None:
            return node
        if val == "(":
            e = self.expr()
            self.take(")")
            return e
        if val == "[":
            return ("arr", self.seq("]"))
        if val == "{":
            return self.dict_pairs()
        raise SyntaxError(f"unexpected {val!r}")


def gd_str(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v)) if abs(v) < 1e16 else repr(v)
    return str(v)


class Evaluator:
    def __init__(self, resolve):
        self.resolve = resolve  # (name or (owner, attr)) -> value, raises UnresolvedError

    def ev(self, n):
        fn = getattr(self, "ev_" + n[0], None)
        if fn is None:
            raise UnresolvedError
        return fn(n)

    @staticmethod
    def ev_lit(n):
        return n[1]

    def ev_arr(self, n):
        return [self.ev(x) for x in n[1]]

    def ev_dict(self, n):
        return {gd_str(self.ev(k)): self.ev(v) for k, v in n[1]}

    def ev_name(self, n):
        return self.resolve(n[1])

    def ev_attr(self, n):
        if n[1][0] == "name":
            return self.resolve((n[1][1], n[2]))
        raise UnresolvedError

    def ev_idx(self, n):
        base, i = self.ev(n[1]), self.ev(n[2])
        return base[gd_str(i)] if isinstance(base, dict) else base[i]

    def ev_tern(self, n):
        return self.ev(n[2]) if self.ev(n[1]) else self.ev(n[3])

    def ev_un(self, n):
        v = self.ev(n[2])
        return {"-": lambda: -v, "+": lambda: v, "~": lambda: ~v}.get(n[1], lambda: not v)()

    def ev_bin(self, n):
        return self.binop(n[1], n[2], n[3])

    def ev_call(self, n):
        return self.call(n[1], [self.ev(a) for a in n[2]])

    def binop(self, op, a_n, b_n):
        a = self.ev(a_n)
        if op in ("and", "&&"):
            return a and self.ev(b_n)
        if op in ("or", "||"):
            return a or self.ev(b_n)
        b = self.ev(b_n)
        if op == "/" and isinstance(a, int) and isinstance(b, int) and not isinstance(a, bool):
            return int(a / b)  # GDScript integer division truncates
        if op == "%" and isinstance(a, int) and isinstance(b, int):
            return int(math.fmod(a, b))
        if op == "%" and isinstance(a, str):
            raise UnresolvedError  # string formatting: leave as expression
        ops = {"+": lambda: a + b, "-": lambda: a - b, "*": lambda: a * b, "/": lambda: a / b,
               "%": lambda: math.fmod(a, b), "**": lambda: a ** b, "<<": lambda: a << b, ">>": lambda: a >> b,
               "&": lambda: a & b, "|": lambda: a | b, "^": lambda: a ^ b, "==": lambda: a == b,
               "!=": lambda: a != b, "<": lambda: a < b, ">": lambda: a > b, "<=": lambda: a <= b,
               ">=": lambda: a >= b, "in": lambda: a in b}  # pyright: ignore[reportOperatorIssue]
        if isinstance(a, list) and isinstance(b, (int, float)) and op in "*/+-":
            return [{"*": x * b, "/": x / b, "+": x + b, "-": x - b}[op] for x in a]  # Vector * scalar
        return ops[op]()

    def call(self, fn, args):
        name = fn[1] if fn[0] == "name" else None
        if name in CTORS:
            return [float(x) if "i" not in name else int(x) for x in args]
        if name == "Color":
            if len(args) == 1 and isinstance(args[0], str):
                return "#" + args[0].lstrip("#")
            return "rgba(" + ",".join(f"{float(x):.3f}" for x in args) + ")"
        if name in ("float", "int", "str", "bool"):
            return {"float": float, "int": int, "str": gd_str, "bool": bool}[name](args[0])
        if name in ("min", "max", "minf", "maxf", "mini", "maxi"):
            return (min if name.startswith("min") else max)(args)
        if name == "pow":
            return args[0] ** args[1]
        if name in ("sqrt", "floor", "ceil", "round", "abs", "absf", "absi"):
            f = {"sqrt": math.sqrt, "floor": math.floor, "ceil": math.ceil, "round": round}.get(name, abs)
            return f(args[0])
        if name in ("preload", "load"):
            return f"<{name} {args[0]}>"
        if fn[0] == "attr" and fn[2] in ("keys", "values", "size"):
            base = self.ev(fn[1])
            return {"keys": lambda: list(base), "values": lambda: list(base.values()),
                    "size": lambda: len(base)}[fn[2]]()
        raise UnresolvedError


CONST_RE = re.compile(r"^(?:static\s+)?const\s+([A-Za-z_]\w*)\s*(?::\s*[\w\[\], ]*)?\s*:?=\s*", re.M)


def skip_string(text, i):
    """Index just past the string literal that starts at text[i]."""
    n, c = len(text), text[i]
    q = text[i:i + 3] if text[i:i + 3] == '"""' else c
    j = text.find(q, i + len(q)) if len(q) == 3 else i + 1
    if len(q) == 1:
        while j < n and text[j] != q:
            j += 2 if text[j] == "\\" else 1
    return j + len(q)


def expr_end(text, start):
    """Where a const's expression ends: the first newline outside brackets, strings and comments."""
    depth, i, n = 0, start, len(text)
    while i < n:
        c = text[i]
        if c in "\"'":
            i = skip_string(text, i)
            continue
        if c == "#":
            nl = text.find("\n", i)
            i = n if nl < 0 else nl
            continue
        if c in "([{":
            depth += 1
        elif c in ")]}":
            depth -= 1
        elif c == "\n" and depth <= 0 and text[i - 1] != "\\":
            break
        i += 1
    return i


def split_consts(text):
    """Yield (name, line_no, expr_source) for each top-level const, joining continuation lines."""
    for m in CONST_RE.finditer(text):
        start = m.end()
        yield m.group(1), text.count("\n", 0, m.start()) + 1, text[start:expr_end(text, start)].strip()


def strict(v):
    """A value another constant may build on (an unevaluated expression is not)."""
    if isinstance(v, str) and v.startswith("<expr: "):
        raise UnresolvedError
    return v


class ConstTable:
    """Every module's constants, evaluated on demand with cycle detection."""

    def __init__(self, files):
        self.src = {mod: {name: (line, e) for name, line, e in split_consts(t)} for mod, t in files.items()}
        self.cache, self.busy = {}, set()

    def evaluate(self, mod, e):
        try:
            val = Evaluator(lambda r: self.resolve(mod, r)).ev(Parser(tokenize(e)).expr())
        except (UnresolvedError, SyntaxError, KeyError, IndexError, TypeError, ValueError, ZeroDivisionError):
            return "<expr: " + re.sub(r"\s+", " ", e)[:400] + ">"
        return str(val) if isinstance(val, float) and not math.isfinite(val) else val

    def get(self, mod, name):
        key = (mod, name)
        if key in self.cache:
            return self.cache[key]
        if key in self.busy:
            raise UnresolvedError
        self.busy.add(key)
        try:
            self.cache[key] = self.evaluate(mod, self.src[mod][name][1])
            return self.cache[key]
        finally:
            self.busy.discard(key)

    def resolve(self, mod, ref):
        owner, attr = ref if isinstance(ref, tuple) else (mod, ref)  # Owner.CONST or a local name
        if owner in self.src and attr in self.src[owner]:
            return strict(self.get(owner, attr))
        raise UnresolvedError


def evaluate_files(files):
    """files: {module_name: text}. Returns {module: {const: {"line": n, "value": v}}}."""
    t = ConstTable(files)
    return {mod: {name: {"line": t.src[mod][name][0], "value": t.get(mod, name)} for name in t.src[mod]} for mod in t.src}


if __name__ == "__main__":  # self-check
    files = {"A": 'const X: = 2\nconst Y: = {"a": X * 1.5, "b": [Vector2i(1, 2), -X], "c": B.Z + 1}\n'
                  'const W = "s" if X > 1 else "t"\n',
             "B": "const Z := 10 / 4\n"}
    r = evaluate_files(files)
    assert r["A"]["Y"]["value"] == {"a": 3.0, "b": [[1, 2], -2], "c": 3}, r
    assert r["A"]["W"]["value"] == "s" and r["B"]["Z"]["value"] == 2
    print("ok")
