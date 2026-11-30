'use strict';
// 먼저 얻어야 하는 재료(레일리·고대의 배·해적선·랜덤전용·토큰·세라핌·아이템 등)가 필요한 유닛은 가졌을 때만 추천하는지 검사한다.
// 실행용 맵 목록 없이 2.331[C] 조합식 일부를 옮긴 목록으로 확인한다.
const assert=require('node:assert/strict'),path=require('node:path');
const web=path.resolve(__dirname,'../wwwroot'),Strategy=require(path.join(web,'nightmare-strategy.js')),tests=[];
function test(name,fn){try{fn();tests.push({name,passed:true});}catch(error){tests.push({name,passed:false,error:String(error.stack)});}}
const units=[['h001','흔함'],['h00H','안흔함'],['h010','특별'],['r001','희귀'],['h05X','희귀'],['h05Y','희귀'],['h060','기타'],['h06G','기타'],['h06W','랜덤전용'],['h04S','초월'],['h0AN','기타'],['e01A',null],
  ['h03A','전설'],['h047','히든'],['h03U','히든'],['h087','전설'],['h03R','히든'],['h055','히든'],['h04L','전설'],
  ['h049','불멸'],['h05C','영원'],['h058','영원'],['h067','영원'],['h08O','제한'],['h08Q','제한'],['h05G','제한'],['h0C0','변화'],['h05I','제한'],
  ['H09A','초월'],['H08U','초월'],['H0AA','초월'],['H099','초월'],['H0B2','초월'],['H0BK','영원'],['h0A1','세라핌'],['h0A3','세라핌'],['h084','특수'],['h0BC','신비']].map(([rawcode,tier])=>({rawcode,tier,playable:true}));
const recipe=(id,result,needs,extra=[])=>({id,resultUnitRawcode:result,ingredients:[...Object.entries(needs).map(([rawcode,count])=>({type:'UNIT',rawcode,count})),...extra]});
const item=(type,rawcode,count)=>({type,rawcode,count});
const catalog={units,recipes:[
  recipe('A029','h010',{h00H:3}),recipe('R1','r001',{h001:2}),recipe('L1','h03A',{h05X:1,r001:1}),recipe('H1','h047',{h05X:1}),recipe('H2','h03U',{h060:1,r001:1}),recipe('L2','h087',{h05Y:1}),recipe('H3','h03R',{h060:1}),recipe('H4','h055',{r001:1}),recipe('L3','h04L',{h010:1}),
  recipe('I1','h049',{h03A:1,h04L:1}),recipe('E1','h05C',{h047:1}),recipe('E2','h058',{h060:2}),recipe('E3','h067',{r001:1},[item('ITEM','AI00',1)]),recipe('M1','h08O',{r001:1},[item('ITEM','AI02',1)]),
  recipe('M2','h08Q',{r001:1},[item('SKPT','SKPT',4)]),recipe('M3','h05G',{r001:1},[item('RMAX','h05G',40)]),recipe('C1','h0C0',{r001:1},[item('CHCT','CHCT',1)]),recipe('M4','h05I',{h0C0:1}),
  recipe('T1','H09A',{h04L:1,h04S:1}),recipe('T2','H08U',{h03R:1,h04S:1}),recipe('T3','H0AA',{h0AN:1,h055:1,h04S:1}),recipe('T4','H099',{r001:1,h04S:1}),recipe('T5','H0B2',{h03U:1,h04S:1}),
  {id:'ET02',resultUnitRawcode:'H0BK',ingredients:[{type:'UNIT',rawcode:'H08T',acceptedRawcodes:['H099','H0B2'],count:1},item('ITEM','AI01',1),item('NIKA','NIKA',1)]},
  recipe('SPH4','h0A1',{r001:1},[item('GREN','GREN',1)]),recipe('SP01','h084',{},[item('SPEC','A801',1)]),
  recipe('A12C','h0BC',{h06W:1,r001:1,h06G:1}),recipe('TEST','h0BC',{},[item('ITEM','cnob',1),item('ITEM','brac',1)])]};
const check=Strategy.createOwnedMaterials(catalog);
const can=(goals,stock={},context={},locks={})=>check(Object.entries(goals).map(([rawcode,count])=>({rawcode,count})),new Map(Object.entries(stock)),locks,context);

test('units without an obtained-only material are always allowed',()=>{
  for(const code of ['r001','h04L','h055'])assert.equal(can({[code]:1}),true,code);
  // 좀비는 압살롬 도박으로 언제든 이어지므로 막지 않는다.
  assert.equal(can({h010:1}),true);
});
test('rare Rayleigh, the ancient ship and the pirate ship must be owned, at any depth',()=>{
  for(const [code,need] of [['h03A','h05X'],['h047','h05X'],['h049','h05X'],['h05C','h05X'],['h087','h05Y'],['h03U','h060'],['h03R','h060'],['H08U','h060']]){
    assert.equal(can({[code]:1}),false,code);assert.equal(can({[code]:1},{[need]:1}),true,code);
  }
  assert.equal(can({h058:1},{h060:1}),false);assert.equal(can({h058:1},{h060:2}),true);
});
test('an already made intermediate or the goal itself needs nothing more',()=>{
  assert.equal(can({h049:1},{h03A:1}),true);assert.equal(can({h05C:1},{h047:1}),true);assert.equal(can({h03U:1},{h03U:1}),true);
});
test('one material is not counted for two goals and kept or protected units are not consumed',()=>{
  assert.equal(can({h03A:1,h047:1},{h05X:1}),false);assert.equal(can({h03A:1,h047:1},{h05X:2}),true);
  assert.equal(can({h03A:1,h049:1},{h03A:1}),false);assert.equal(can({h03A:1,h049:1},{h03A:1,h05X:1}),true);
  assert.equal(can({h047:1},{h05X:1},{},{h05X:1}),false);
});
test('items must be confirmed as owned',()=>{
  for(const [code,need] of [['h067','AI00'],['h08O','AI02']]){
    assert.equal(can({[code]:1}),false,code);assert.equal(can({[code]:1},{},{items:{[need]:0}}),false);assert.equal(can({[code]:1},{},{items:{[need]:1}}),true);
  }
});
test('a mystery unit needs its random-only unit and the token, and the item route does not bypass them',()=>{
  assert.equal(can({h0BC:1}),false);assert.equal(can({h0BC:1},{h06W:1}),false);assert.equal(can({h0BC:1},{h06G:1}),false);
  assert.equal(can({h0BC:1},{h06W:1,h06G:1}),true);assert.equal(can({h0BC:2},{h06W:1,h06G:2}),false);
});
test('seraphim and special units count only when owned',()=>{
  assert.equal(can({h0A1:1}),false);assert.equal(can({h084:1}),false);assert.equal(can({H0AA:1}),false);
  assert.equal(can({H0AA:1},{h0A1:1}),true);assert.equal(can({H0AA:1},{h0A3:1}),true);
});
test('transcendence material comes from one wisp: owned, or the tenth story reward still ahead',()=>{
  assert.equal(can({H09A:1}),true);assert.equal(can({H09A:1},{},{storyIndex:10}),true);
  assert.equal(can({H09A:1},{},{storyIndex:11}),false);
  assert.equal(can({H09A:1},{e01A:1},{storyIndex:11}),true);assert.equal(can({H09A:1},{h04S:1},{storyIndex:11}),true);
  assert.equal(can({H09A:1},{H09A:1},{storyIndex:14}),true);
});
test('limited recipe conditions block only when the read value is short',()=>{
  const special=fields=>({special:fields});
  assert.equal(can({h08Q:1}),true);assert.equal(can({h08Q:1},{},special({skillPoints:3})),false);assert.equal(can({h08Q:1},{},special({skillPoints:4})),true);
  assert.equal(can({h05I:1},{},special({transformationCount:0})),false);assert.equal(can({h05I:1},{},special({transformationCount:1})),true);assert.equal(can({h05I:1},{h0C0:1},special({transformationCount:0})),true);
  assert.equal(can({h0C0:1,h05I:1},{},special({transformationCount:1})),false);
  assert.equal(can({h05G:1},{},special({round:40})),true);assert.equal(can({h05G:1},{},special({round:41})),false);
});
test('an upgrade with alternative sources uses an owned form first and still needs its item and trait',()=>{
  const ready={items:{AI01:1},special:{nikaEnhancement:{status:'confirmed',stage:1}},storyIndex:12};
  assert.equal(can({H0BK:1},{H0B2:1},ready),true);assert.equal(can({H0BK:1},{H099:1},ready),true);assert.equal(can({H0BK:1},{},ready),false);
  assert.equal(can({H0BK:1},{H099:1},{...ready,items:{}}),false);
  assert.equal(can({H0BK:1},{H099:1},{...ready,special:{nikaEnhancement:{status:'confirmed',stage:0}}}),false);
});

const report={passed:tests.filter(row=>row.passed).length,total:tests.length,tests};console.log(JSON.stringify(report,null,2));if(report.passed!==report.total)process.exitCode=1;
