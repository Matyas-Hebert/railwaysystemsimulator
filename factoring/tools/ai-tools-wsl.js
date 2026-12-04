import {spawn} from "node:child_process";

export function wslTarget(filename, platform=process.platform) {
    if (platform !== "win32") return null;
    const match = /^\\\\(?:wsl\.localhost|wsl\$)\\([^\\]+)(\\.*)$/i.exec(filename);
    return match ? {distribution:match[1],filename:match[2].replaceAll("\\", "/")} : null;
}

export async function inspectThroughWsl(target, options) {
    // No shell interpolation: send Unicode JSON on stdin to the Linux runtime.
    const child=spawn("wsl.exe",["-d",target.distribution,"--","node",target.filename,"page","-"],{windowsHide:true,stdio:["pipe","pipe","pipe"]});
    let stdout="",stderr="";
    child.stdout.setEncoding("utf8");child.stderr.setEncoding("utf8");
    child.stdout.on("data",chunk=>stdout+=chunk);child.stderr.on("data",chunk=>stderr+=chunk);
    child.stdin.on("error",()=>{});
    const finished=new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve);});
    child.stdin.end(JSON.stringify(options));
    const code=await finished;
    let response;
    try{response=JSON.parse(stdout.replace(/^\uFEFF/,""));}
    catch{throw new Error(`WSL page adapter failed (exit ${code}): ${stderr.trim()||stdout.trim()||"No JSON response"}`);}
    if(code!==0||!response.ok)throw new Error(response.error?.message??`WSL page adapter exited with ${code}.`);
    return response.result;
}
