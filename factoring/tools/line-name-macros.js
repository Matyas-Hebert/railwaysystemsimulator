export function expandLineNameMacros(name, macros) {
    if (!macros || typeof macros !== "object" || Array.isArray(macros)) {
        throw new Error("config/generator/macros.json must contain an object of macro definitions.");
    }
    // A macro is an entire whitespace- or pipe-delimited token starting with a dot.
    // One pass: replacement text is literal, and comments are never processed.
    return name.replace(/[^\s|]+/g, token => {
        if (!token.startsWith(".")) return token;
        if (!Object.hasOwn(macros, token)) {
            throw new Error(`Unknown line-name macro "${token}" in line "${name}". Define it in config/generator/macros.json.`);
        }
        const definition = macros[token];
        if (!Array.isArray(definition) || typeof definition[0] !== "string") {
            throw new Error(`Invalid definition for macro "${token}" in config/generator/macros.json: expected [replacement, comment].`);
        }
        return definition[0];
    });
}
