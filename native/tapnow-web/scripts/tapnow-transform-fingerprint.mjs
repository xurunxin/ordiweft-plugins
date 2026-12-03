import { createHash } from "node:crypto";

// Published chunks rename local symbols on every deployment. Hash syntax and wire literals,
// resolving helper bodies and enum values, rather than their generated variable names.
export function transformFingerprint(fn, defs = new Map(), enums = new Map()) {
  const active = new Set();
  function functionShape(node) {
    if (active.has(node)) return { recursive: true };
    active.add(node);
    const names = new Map();
    const symbol = (name) => {
      if (!names.has(name)) names.set(name, names.size);
      return names.get(name);
    };
    function shape(n, parent, key) {
      if (n === null || typeof n !== "object") return n;
      if (Array.isArray(n)) return n.map((x) => shape(x, parent, key));
      const literal = n.type === 'StringLiteral' ? n.value :
        n.type === 'TemplateLiteral' && n.expressions.length === 0 ? n.quasis[0].value.cooked : undefined;
      // UI-only dynamic imports receive new Vite chunk hashes on every publish.
      // Keep the module identity while excluding the content-address suffix.
      if(literal !== undefined && parent?.type==='CallExpression'&&parent.callee?.type==='Import')
        return {type:'StringLiteral',value:literal.replace(/-[A-Za-z0-9_-]{8}\.js$/,'.js')};
      if (literal !== undefined) return {type:'StringLiteral',value:literal};
      if (n.type === "Identifier") {
        const property =
          (key === "property" &&
            ["MemberExpression", "OptionalMemberExpression"].includes(
              parent?.type,
            ) &&
            !parent.computed) ||
          (key === "key" &&
            ["ObjectProperty", "ObjectMethod"].includes(parent?.type) &&
            !parent.computed);
        if (property) return { property: n.name };
        if (enums.has(n.name)) return { enum: enums.get(n.name) };
        const definition = defs.get(n.name);
        if (definition?.type === "FunctionDeclaration" && key !== "id")
          return { helper: functionShape(definition) };
        if (
          [
            "StringLiteral",
            "TemplateLiteral",
            "NumericLiteral",
            "BooleanLiteral",
            "NullLiteral",
            "ArrayExpression",
            "ObjectExpression",
            "RegExpLiteral",
          ].includes(definition?.type) &&
          !active.has(definition)
        ) {
          active.add(definition);
          const value = shape(definition, null, "");
          active.delete(definition);
          return { constant: value };
        }
        if (
          [
            "Math",
            "Object",
            "Number",
            "String",
            "Array",
            "JSON",
            "undefined",
            "NaN",
            "Infinity",
          ].includes(n.name)
        )
          return { global: n.name };
        return { symbol: symbol(n.name) };
      }
      const out = {};
      for (const k of Object.keys(n).sort()) {
        if (
          [
            "start",
            "end",
            "loc",
            "extra",
            "leadingComments",
            "trailingComments",
            "innerComments",
            "id",
          ].includes(k) &&
          ([
            "start",
            "end",
            "loc",
            "extra",
            "leadingComments",
            "trailingComments",
            "innerComments",
          ].includes(k) ||
            n.type === "FunctionDeclaration")
        )
          continue;
        out[k] = shape(n[k], n, k);
      }
      return out;
    }
    const out = shape(node, null, "");
    active.delete(node);
    return out;
  }
  return createHash("sha256")
    .update(JSON.stringify(functionShape(fn)))
    .digest("hex");
}
