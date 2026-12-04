import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { expandLineNameMacros } from "../line-name-macros.js";

test("macros expand literal replacement text and ignore comments", () => {
    const macros = { ".A": [";>[0]=VRT20>[1]+12;<[0]=VRT20<[1]-17", ".unknown comment"], ".B": ["Nick $&", "ignored"] };
    assert.equal(expandLineNameMacros("[PR] R 12 | .B | 60 | .A |", macros), "[PR] R 12 | Nick $& | 60 | ;>[0]=VRT20>[1]+12;<[0]=VRT20<[1]-17 |");
    assert.equal(expandLineNameMacros(".B\t.B", macros),"Nick $&\tNick $&");
});
test("unknown and invalid macro definitions fail explicitly", () => {
    assert.throws(()=>expandLineNameMacros("R 1 | .missing |",{}),/Unknown.*\.missing.*R 1/);
    assert.throws(()=>expandLineNameMacros(".bad",{".bad":"text"}),/Invalid definition/);
    assert.throws(()=>expandLineNameMacros(".bad",{".bad":[42]}),/Invalid definition/);
    assert.throws(()=>expandLineNameMacros("R 1",null),/must contain an object/);
});
test("embedded dots remain unchanged; replacements are single-pass", () => {
    const name="Hl.N.-Zličín | Rychnov n.Kněžnou | 1.5";
    assert.equal(expandLineNameMacros(name,{}),name);
    assert.equal(expandLineNameMacros(".A",{".A":[".literal",""]}),".literal");
});
test("current source names have no undefined macro tokens",async()=>{
    const map=JSON.parse(await fs.readFile(new URL("../../../json/metronew.json",import.meta.url),"utf8"));
    const macros=JSON.parse(await fs.readFile(new URL("../../config/generator/macros.json",import.meta.url),"utf8"));
    for(const line of Object.values(map.lines)) {
        const expanded=expandLineNameMacros(line.name,macros);
        if(!line.name.split(/[\s|]+/).some(token=>token.startsWith(".")))assert.equal(expanded,line.name);
    }
});

test("pipes delimit macros without surrounding whitespace", () => {
    const macros = { ".A": ["replacement", "ignored"] };
    assert.equal(expandLineNameMacros("R 1|.A|.A", macros), "R 1|replacement|replacement");
    assert.equal(expandLineNameMacros(".A|Hl.N.", macros), "replacement|Hl.N.");
    assert.throws(() => expandLineNameMacros("R 1|.missing|", macros), /Unknown.*\.missing/);
});
