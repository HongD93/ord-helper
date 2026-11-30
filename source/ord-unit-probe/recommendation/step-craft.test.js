'use strict';
// 조합(희귀 단위)·자동 조합(한 번에) 대상이 화면 연결부에서 실제 조합 요청까지 이어지는지, 오버레이 버튼 두 개의 요청이 섞이지 않는지 검사한다.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const web=path.resolve(__dirname,'../wwwroot'),hash='a'.repeat(64),tests=[];
const source=fs.readFileSync(path.join(web,'nightmare-advisor-integration.js'),'utf8');
const settle=async()=>{for(let index=0;index<10;index+=1)await Promise.resolve();};
async function test(name,fn){try{await fn();tests.push({name,passed:true});}catch(error){tests.push({name,passed:false,error:String(error.stack)});}}
function makeBridge(){const sent=[],listeners=[];return {sent,postMessage(message){sent.push(message);},addEventListener(type,run){listeners.push(run);},removeEventListener(){},last:()=>sent.at(-1),press(actionId){for(const run of listeners)run({data:{type:'recommendation-overlay-action',actionId}});}};}
async function start(result,options={}){
  let now=100000,serial=0,callbacks=null;const timers=new Map(),workers=[],crafts=[],requests=[];
  class Worker{constructor(){this.messages=[];workers.push(this);}postMessage(message){this.messages.push(message);}terminate(){}}
  const panel={update(){},setSettings(){},getSettings(){return{boss:'unknown',round:null,wood:null,direction:'all'};},overlayRecommendation(){return options.card||null;},requestOverlayAction(action,key){requests.push({action,key});},setExpanded(){},destroy(){}};
  const context=vm.createContext({Map,Set,Array,Object,Boolean,Number,String,JSON,Worker,Date:{now:()=>now},
    setTimeout(run,ms){timers.set(++serial,{at:now+ms,run});return serial;},clearTimeout(id){timers.delete(id);},setInterval(){return 0;},clearInterval(){},
    chrome:options.bridge?{webview:options.bridge}:undefined,OrdNightmareRewardBudget:require(path.join(web,'nightmare-reward-budget.js')),OrdNightmareRandomForecast:require(path.join(web,'nightmare-random-forecast.js')),
    OrdNightmarePanel:{create(options){callbacks=options;return panel;}},
    fetch:async()=>({ok:true,json:async()=>({catalogMapHash:hash,map:{sha256:hash}})})});
  vm.runInContext(source,context,{filename:'nightmare-advisor-integration.js',timeout:1000});
  const integration=context.OrdNightmareIntegration.create({host:{},onOpenUnit(){},onShowRecipe(){},onStopCraft(){},onCraftTarget(code,target){crafts.push({code,target});}});
  const state={catalog:{map:{sha256:hash}},counts:new Map([['h003',1]]),liveState:{tone:'live',checking:false},
    snapshot:{sessionIdentity:'session-a',processId:1,timestamp:'t',catalogMatchesLoadedArchive:true,loadedMapHash:hash,localPlayer:0},capabilities:{supportedRecipeIds:new Set(['A00U']),choiceWispSupported:true,protectedCountsSupported:true,exactPlanSupported:true}};
  Object.defineProperty(state,'receivedAt',{get:()=>now});
  const tick=ms=>{now+=ms;for(const [id,timer] of Array.from(timers))if(timer.at<=now){timers.delete(id);timer.run();}};
  integration.update(state);await settle();tick(150);
  assert.equal(workers.length,1);workers[0].onmessage({data:{type:'ready'}});
  workers[0].onmessage({data:{type:'result',revision:workers[0].messages.at(-1).revision,result}});
  return {callbacks,crafts,requests};
}
const steps=[{type:'craft',recipeId:'A00U'}];
const step=(rawcode,extra)=>({rawcode,origin:'step_target',forRawcode:'h0A8',available:true,resourcesReady:true,protectedCounts:{},expectedSteps:steps,...extra});
const early=(stepTargets,extra)=>({phase:'early_story',targetDeck:null,alternatives:[],earlyStory:{candidates:[{rawcode:'h0A8',count:1,owned:0}]},goalCraftTargets:[],craftTargets:[],stepTargets,...extra});
const deck=(stepTargets,extra)=>({targetDeck:{id:'deck',goals:[{rawcode:'H09A',count:1}],assessment:{compositionStatus:'complete'},acquisitionPlan:{sharedChoiceFeasible:true},...extra},alternatives:[],goalCraftTargets:[],craftTargets:[],stepTargets});

(async()=>{
  await test('the rare step and the all-at-once step are crafted before and after the first legend',async()=>{
    for(const make of [early,deck]){
      const env=await start(make({focusRawcode:'h0A8',rare:step('h02A'),once:step('h0A8')}));
      env.callbacks.onCraftTarget('h02A',undefined,'step');env.callbacks.onCraftTarget('h0A8',undefined,'step');
      assert.deepEqual(env.crafts.map(row=>row.code),['h02A','h0A8']);
    }
  });
  await test('a step that is not ready, not listed or asked without the step origin is not crafted',async()=>{
    const env=await start(early({focusRawcode:'h0A8',rare:step('h02A',{available:false}),once:step('h0A8',{resourcesReady:false})}));
    env.callbacks.onCraftTarget('h02A',undefined,'step');env.callbacks.onCraftTarget('h0A8',undefined,'step');env.callbacks.onCraftTarget('h03V',undefined,'step');
    const plain=await start(early({focusRawcode:'h0A8',rare:step('h02A'),once:null}));plain.callbacks.onCraftTarget('h02A');
    const incomplete=await start(deck({focusRawcode:'H09A',rare:step('h02A'),once:null},{assessment:{compositionStatus:'incomplete'}}));incomplete.callbacks.onCraftTarget('h02A',undefined,'step');
    assert.equal(env.crafts.length+plain.crafts.length+incomplete.crafts.length,0);
  });
  await test('a legend candidate row still crafts through its own goal path',async()=>{
    const whole={rawcode:'h0A8',towardRawcode:'h0A8',origin:'early_story_whole_goal',available:true,isWholeGoal:true,resourcesReady:true,protectedCounts:{},expectedSteps:steps};
    const env=await start(early(null,{goalCraftTargets:[whole],craftTargets:[whole]}));env.callbacks.onCraftTarget('h0A8','h0A8');env.callbacks.onCraftTarget('h03V');
    assert.deepEqual(env.crafts.map(row=>row.code),['h0A8']);
  });
  await test('each overlay button carries its own one-time request',async()=>{
    const card={title:'네코마무시 조합',detail:'',percent:50,action:'craft',actionKey:'once-key',rareAction:'craft',rareActionKey:'rare-key'},bridge=makeBridge();
    const env=await start(early({focusRawcode:'h0A8',rare:step('h02A'),once:step('h0A8')}),{card,bridge});
    const first=bridge.last();assert.equal(first.action,'craft');assert.equal(first.rareAction,'craft');assert.notEqual(first.actionId,first.rareActionId);
    bridge.press(first.rareActionId);assert.deepEqual(env.requests.map(row=>row.key),['rare-key']);
    bridge.press(first.rareActionId);bridge.press(first.actionId);assert.equal(env.requests.length,1,'a used card is not replayed');
    bridge.press(bridge.last().actionId);assert.deepEqual(env.requests.map(row=>row.key),['rare-key','once-key']);
  });
  await test('a rare step that cannot be crafted yet is shown without a request id',async()=>{
    const card={title:'라분 조합',detail:'',percent:35,action:null,actionKey:null,rareAction:'wait',rareActionKey:'rare-key'},bridge=makeBridge();
    await start(early({focusRawcode:'h0A8',rare:step('h02A',{available:false}),once:null}),{card,bridge});
    assert.equal(bridge.last().rareAction,'wait');assert.equal(bridge.last().rareActionId,null);assert.equal(bridge.last().actionId,null);
  });
  const report={passed:tests.filter(row=>row.passed).length,total:tests.length,tests};console.log(JSON.stringify(report,null,2));if(report.passed!==report.total)process.exitCode=1;
})();
