import { describe, expect, it } from "vitest";
import { codegenSites } from "../codegen.ts";

describe("code-generation gate patterns", () => {
  it.each([
    ["new Function", 'var f=new Function("return 1")'],
    ["a bare Function call, as minified Zod writes it", "try{return Function(``),!0}catch{return!1}"],
    ["an alias of Function, as minified Zod writes it", "compile(){let e=Function,t=this?.content??[``];return new e(...O)}"],
    ["eval", 'eval("1")'],
    ["an alias of eval", "const run=eval;run(code)"],
    ["a string setTimeout", 'setTimeout("alert(1)",0)'],
    ["a string setInterval", "setInterval(`tick()`,10)"],
    ["eval through the global object", 'window.eval("1")'],
    ["Function through globalThis", 'new globalThis.Function("return 1")'],
    ["eval looked up by name", 'globalThis["eval"]("1")'],
    ["an indirect eval", '(0,eval)("this")'],
  ])("flags %s", (_name, code) => {
    expect(codegenSites(code).length).toBeGreaterThan(0);
  });

  it.each([
    ["isFunction", "if(isFunction(x))y()"],
    ["a method named eval", "parser.eval(x)"],
    ["Function.prototype", "var t=Function.prototype.toString"],
    ["typeof checks", 'typeof x=="function"'],
    ["a function setTimeout", "setTimeout(()=>tick(),10)"],
    ["a property named Function", "obj.Function(1)"],
  ])("leaves %s alone", (_name, code) => {
    expect(codegenSites(code)).toEqual([]);
  });
});
