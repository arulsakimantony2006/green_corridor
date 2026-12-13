(function(){
var $=function(s){return document.querySelector(s)},$$=function(s){return [].slice.call(document.querySelectorAll(s))};
var mode="in";
function setMode(m){mode=m;var up=m==="up";$("#nameRow").classList.toggle("hide",!up);$("#roleRow").classList.toggle("hide",!up);
$("#authTitle").textContent=up?"Create your Green Corridor account":"Sign in to Green Corridor";$("#authBtn").textContent=up?"Create account":"Sign in";
$("#swText").textContent=up?"Already registered?":"New to Green Corridor?";$("#swBtn").textContent=up?"Sign in":"Create an account";$("#err").textContent=""}
$("#swBtn").onclick=function(){setMode(mode==="in"?"up":"in")};
var ROLE={"Ambulance driver":"driver","Hospital dispatcher":"dispatcher","Traffic control officer":"officer"};
var ALLOW={driver:["live"],dispatcher:["live","signals","dispatch"],officer:["live","signals"],admin:["live","signals","dispatch"]};
function api(p,b){return fetch("/api/"+p,{method:b?"POST":"GET",headers:b?{"Content-Type":"application/json"}:{},body:b?JSON.stringify(b):undefined}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"Request failed");return d})})}
function enter(u){$("#who").textContent=u.name+" ("+u.role+")";$$("nav button").forEach(function(b){b.classList.toggle("hide",ALLOW[u.role].indexOf(b.dataset.v)<0)});$("#auth").classList.add("hide");$("#app").classList.remove("hide");show("live")}
$("#authForm").onsubmit=function(e){e.preventDefault();$("#err").textContent="";
var up=mode==="up",body={email:$("#email").value.trim(),password:$("#pw").value};
if(up){body.name=$("#fname").value.trim();body.role=ROLE[$("#roleRow select").value]}
var p=api("auth/"+(up?"register":"login"),body);
if(up)p=p.then(function(r){if(r.pending)throw new Error("Account created. An admin must approve it before you can sign in.");return api("auth/login",{email:body.email,password:body.password})});
p.then(function(r){enter(r.user)}).catch(function(x){$("#err").textContent=x.message})};
api("auth/me").then(function(r){enter(r.user)}).catch(function(){});
$("#out").onclick=function(){api("auth/logout",{});stop();$("#app").classList.add("hide");$("#auth").classList.remove("hide");$("#pw").value=""};
$$("nav button").forEach(function(b){b.onclick=function(){show(b.dataset.v)}});
function show(v){if(v==="live")setTimeout(function(){window.gcMap&&window.gcMap()},60);$$(".view").forEach(function(s){s.classList.toggle("hide",s.id!==v)});$$("nav button").forEach(function(b){b.setAttribute("aria-current",b.dataset.v===v)})}

function stop(){if(window.gcStop)window.gcStop()}
})();
