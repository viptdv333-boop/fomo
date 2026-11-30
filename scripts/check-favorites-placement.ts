import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const source=readFileSync("src/components/chart/DrawingToolbar.tsx","utf8");
const ast=ts.createSourceFile("DrawingToolbar.tsx",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const fn=ast.statements.find((n): n is ts.FunctionDeclaration=>ts.isFunctionDeclaration(n)&&n.name?.text==="placeFavorites")!;
const code=ts.transpileModule(fn.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
for(const scale of [1,2]) for(const width of [230,370]) {
 const host={clientWidth:390,clientHeight:600,getBoundingClientRect:()=>({left:16,top:66})};
 const bar={offsetWidth:width,offsetHeight:46,style:{left:"",top:""}};
 const star={left:25,right:63,top:124,bottom:160};
 const toggle={getBoundingClientRect:()=>star};
 const context=vm.createContext({appDisplayScale:()=>scale,bar,host,toggle});
 vm.runInContext(code,context);
 for(const position of [null,{x:28,y:130}]) {
  (context as any).position=position;
  const result=vm.runInContext("placeFavorites(bar,host,position,toggle)",context);
  assert.ok(result.x>=16&&result.y>=66);
  assert.ok(result.x+width*scale<=16+390*scale);
  const overlap=result.x<star.right&&result.x+width*scale>star.left&&result.y<star.bottom&&result.y+46*scale>star.top;
  assert.equal(overlap,false,`star covered: scale=${scale}, width=${width}`);
 }
 console.log("PASS favorites: default/stored position never covers star",{scale,width});
}
