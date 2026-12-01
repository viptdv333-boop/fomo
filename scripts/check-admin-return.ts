/** Exercise the actual admin layout and global app-link click handler. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require=createRequire(import.meta.url);
const compile=(s:string)=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;
const read=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const Link=()=>null;
function layout(terminal:boolean){
 const mod={exports:{} as any};
 const mocks:Record<string,unknown>={
  "next/link":{default:Link},
  "@/components/layout/SessionProvider":{default:()=>null},
  "@/lib/site-mode":{isTerminalSite:()=>terminal},
  "@/components/admin/AdminPullToRefresh":{default:()=>null},
  "@/components/admin/AdminBadge":{default:()=>null},
 };
 vm.runInNewContext(compile(read("src/app/admin/layout.tsx")),{module:mod,exports:mod.exports,require:(id:string)=>mocks[id]??require(id)});
 return mod.exports.default({children:null});
}
function find(node:any):any {
 if(!node)return;
 if(Array.isArray(node)){for(const n of node){const found=find(n);if(found)return found;}return;}
 if(typeof node!=="object")return;
 if(typeof node.props?.children==="string"&&node.props.children.includes("Вернуться на сайт"))return node;
 return find(node.props?.children);
}
for(const terminal of [false,true]){
 const a=find(layout(terminal));assert.ok(a);
 assert.equal(a.type,"a","Leaving admin must use a native document navigation, not Next Link");
 assert.equal(a.props.href,terminal?"/terminal":"/feed");
 assert.ok(Object.hasOwn(a.props,"data-full-navigation"));
 assert.equal(a.props.onClick,undefined,"No client hydration is required for return navigation");
}
const source=read("src/components/app/tabhost/AppTabHost.tsx");
const ast=ts.createSourceFile("AppTabHost.tsx",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let code="";
function visit(n:ts.Node){
 if(ts.isVariableDeclaration(n)&&n.name.getText(ast)==="onClick"&&n.initializer?.getText(ast).includes("isHostHref"))code=n.initializer.getText(ast);
 ts.forEachChild(n,visit);
}
visit(ast);assert.ok(code);
let intercepted=0;
const click=vm.runInNewContext(compile("("+code+")"),{isHostHref:(href:string)=>href==="/feed",hostNavigate:()=>{intercepted++;return true;}});
function event(full:boolean,button=0){
 const a={target:"",getAttribute:()=>"/feed",hasAttribute:(key:string)=>full&&key==="data-full-navigation",closest:()=>null};
 return {defaultPrevented:false,button,metaKey:false,ctrlKey:false,shiftKey:false,altKey:false,target:{closest:()=>a},preventDefault(){this.defaultPrevented=true;}};
}
const returnClick=event(true);click(returnClick);
assert.equal(returnClick.defaultPrevented,false,"App tab host must leave the return link to browser navigation");
assert.equal(intercepted,0);
const ordinary=event(false);click(ordinary);assert.equal(ordinary.defaultPrevented,true);assert.equal(intercepted,1,"Normal dock-root links still use the app cache");
const middle=event(false,1);click(middle);assert.equal(middle.defaultPrevented,false);
console.log("PASS: native admin return on both sites; app-host interception excluded; cached tab links and modified clicks retained");
