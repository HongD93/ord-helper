(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.OrdNightmareRoleAdvisor=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  // 보유 패 기준 역할 추천(2.331 악몽 65라운드). 자료: data/nightmare-role-profile-2.331.json.
  // 팀 처치 시간은 분석 폴더 team-calc-2331.cjs와 같은 계산이다.
  // - 팀 방깎 = 범위 방깎(상시 + 발동형 x 가동률) + 아머브레이크 평균 중첩 + 징베 표식 조건부 25(자료 breakMarkerUnits).
  // - 현기증처럼 같은 감속 버프를 쓰는 발동형 이감(효과 6번째 값)은 겹치지 않으므로 하나라도 걸린 시간 비율 x 빈도 가중 감속으로 센다.
  // - 피해 증폭은 팀에서 가장 높은 대상 상태를 유닛 자신이 건 상태와 비교해 피해 종류별 비중에 곱한다.
  // - 범위 스턴은 전설 이상만 세고, 이감과 합친 남은 이동 비율 = (1 - 이감) x (1 - 스턴 가동률)이다.
  const upperTiers=new Set(["초월","불멸","영원","제한","신비","왜곡","변화","세라핌"]);
  const targets=["line","boss","enraged"];
  const finite=x=>typeof x==="number"&&Number.isFinite(x);
  const countsOf=value=>{
    const out=new Map();
    const rows=value instanceof Map?Array.from(value):Array.isArray(value)?value.map(row=>Array.isArray(row)?row:[row?.rawcode,row?.count]):Object.entries(value||{});
    for(const [code,count] of rows)if(typeof code==="string"&&Number.isSafeInteger(count)&&count>0)out.set(code,(out.get(code)||0)+count);
    return out;
  };

  function create(data,catalog){
    if(data?.schemaVersion!==1||!catalog?.map?.sha256||data.catalogMapHash!==catalog.map.sha256)return null;
    const elders=Array.isArray(data.elders)?data.elders:[],levels=Array.isArray(data.armorLevels)?data.armorLevels:[];
    if(elders.length!==3||levels.length<2||!data.units||!data.enemies||!data.thresholds)return null;
    const units=data.units,stunTiers=new Set(data.stunTiers||[]),known=new Map((catalog.units||[]).map(unit=>[unit.rawcode,unit]));
    const tierOf=code=>known.get(code)?.tier??units[code]?.tier??null;
    const breakMarkerUnits=Array.isArray(data.breakMarkerUnits)?data.breakMarkerUnits:["H09A"];
    const groupedSlow=list=>{
      let rate=0,weighted=0;
      for(const {value,uptime,count} of list){const r=-Math.log(1-Math.min(.9999,uptime))*count;rate+=r;weighted+=value*r;}
      return rate>0?(1-Math.exp(-rate))*weighted/rate:0;
    };

    // 처치 시간 표 보간(처리 속도 기준)과 가장 가까운 방깎 단계의 역할 기록.
    function rateAt(seconds,reduction){
      const rates=levels.map((level,index)=>seconds?.[index]?1/seconds[index]:0);
      const value=Math.max(levels[0],Math.min(levels[levels.length-1],reduction));
      const upper=levels.findIndex(level=>level>=value);
      if(upper<=0)return rates[0];
      const lower=upper-1,share=(value-levels[lower])/(levels[upper]-levels[lower]);
      return rates[lower]+(rates[upper]-rates[lower])*share;
    }
    function roleAt(rows,reduction){
      let nearest=0;
      levels.forEach((level,index)=>{if(Math.abs(level-reduction)<Math.abs(levels[nearest]-reduction))nearest=index;});
      const row=rows?.[nearest];
      return Array.isArray(row)?{share:row.slice(0,5),atHit:row.slice(5,10),overTime:row.slice(10,15)}:null;
    }
    // 덱 버프로 바뀐 발동 가동률: 효과 7번째 값(빈도 모형)과 유닛의 공속 배율(as)·초당 공격(ps)·마나 회복(mr)으로 다시 계산한다.
    // 분석 폴더 team-calc-2331.cjs의 rescaledUptime과 같은 계산이다. 공속 배율 상한 5.
    function rescaled(seconds,uptime,model,unit,boost){
      if(!Array.isArray(model)||!(seconds>0)||!(unit?.as>0)||!(unit?.ps>0))return uptime;
      const faster=Math.max(.1,Math.min(5,unit.as+boost.attackSpeed))/unit.as,perSecond=unit.ps*faster,regen=unit.mr||0;
      const [type,first,second,third,wait,regular]=model;
      let frequency=type==="a"?first*faster:type==="m"?(perSecond+regen+boost.manaRegen)/first:(second+boost.healthRegen+third*perSecond)/first;
      if(wait)frequency=1/(1/frequency+wait);
      if(type==="a"&&second)frequency=Math.min(frequency,(perSecond+regen+boost.manaRegen)/second);
      return Number((regular?Math.min(1,frequency*seconds):1-Math.exp(-frequency*seconds)).toFixed(4));
    }
    // 덱의 아군 공속(다른 유닛 것)·마젠·체젠 합과 나스쥬로 공속 -15%.
    function boostsOf(counts,elder){
      const speed=new Map();let manaRegen=0,healthRegen=0;
      for(const [code,count] of counts){
        const unit=units[code];if(!unit?.effects)continue;
        for(const [kind,value,,uptime,aura] of unit.effects){
          const weight=aura?1:finite(uptime)&&uptime>0?1-Math.pow(1-uptime,count):0;
          if(kind==="allyAttackSpeed")speed.set(code,(speed.get(code)||0)+value*weight);
          else if(kind==="allyManaRegen")manaRegen+=value*weight;
          else if(kind==="allyHealthRegen")healthRegen+=value*weight;
        }
      }
      const penalty=elder==="나스쥬로"?-.15:0;
      return code=>({attackSpeed:Array.from(speed).filter(([other])=>other!==code).reduce((sum,[,value])=>sum+value,0)/100+penalty,manaRegen,healthRegen});
    }
    // 덱의 범위·아군 효과(같은 유닛 여러 기: 상시 효과는 한 번, 발동형은 가동률 1 - (1 - u)^n). 가동률은 덱 버프·오로성을 반영한다.
    function areaEffects(counts,elder){
      const total={armor:0,slow:0,stunMiss:1,stunUnits:0},sources={allyAttackDamage:new Map(),allyAttackSpeed:new Map()},grouped=[];
      const boostOf=boostsOf(counts,elders.includes(elder)?elder:null);
      for(const [code,count] of counts){
        const unit=units[code];if(!unit?.effects)continue;
        let stun=false;const boost=boostOf(code);
        for(const [kind,value,seconds,stored,aura,group,model] of unit.effects){
          const uptime=model&&(kind==="stun"||kind==="slow"||kind==="armorReduction")?rescaled(seconds,stored,model,unit,boost):stored;
          const weight=aura?1:finite(uptime)&&uptime>0?1-Math.pow(1-uptime,count):0;
          if(!weight)continue;
          if(kind==="armorReduction")total.armor+=value*weight;
          else if(kind==="slow"&&group&&!aura)grouped.push({value,uptime,count});
          else if(kind==="slow")total.slow+=value*weight;
          else if(kind==="stun"&&stunTiers.has(unit.tier)&&finite(uptime)&&uptime>0){total.stunMiss*=Math.pow(1-uptime,count);stun=true;}
          else if(sources[kind])sources[kind].set(code,(sources[kind].get(code)||0)+value*weight);
        }
        if(stun)total.stunUnits+=count;
      }
      total.slow+=groupedSlow(grouped);
      return {...total,stunUptime:1-total.stunMiss,sources};
    }

    function teamTime(target,elder,input,options){
      const counts=countsOf(input),amplification=options?.amplification!==false,armorBreak=options?.armorBreak!==false;
      const enemy=data.enemies?.[target]?.[elder];if(!enemy||!targets.includes(target))return null;
      const members=Array.from(counts).filter(([code])=>units[code]?.[target]);
      const effects=areaEffects(counts,elder),jinbe=breakMarkerUnits.some(code=>counts.has(code)),lifetimeSolo=seconds=>target==="line"?seconds*.5:seconds;
      let lifetime=30,result=null;
      for(let pass=0;pass<3;pass+=1){
        // 아머브레이크 쌓는 속도(대상 하나당 초당 중첩): 50중첩 도달 시간, 못 닿으면 시간 평균 중첩 x 2 / 단독 생존 시간.
        let stackRate=0;
        if(armorBreak)for(const [code,count] of members){
          const entry=units[code][target],reach=entry.b?.[elder],over=roleAt(entry.r?.[elder],0)?.overTime,seconds=entry.s?.[elder]?.[0];
          if(reach&&reach[0]>0&&reach[1]>.5)stackRate+=count*50/reach[0];
          else if(over&&over[4]>0&&seconds)stackRate+=count*2*over[4]/lifetimeSolo(seconds);
        }
        const reachStacks=stackRate*lifetime;
        const averageBreak=!(stackRate>0)?0:reachStacks<=75?reachStacks/2:75-75*75/(2*reachStacks);
        const reduction=effects.armor+averageBreak+(jinbe&&averageBreak>=10?25:0);
        const best=enemy.base.slice();
        if(amplification)for(const [code] of members){
          const over=roleAt(units[code][target].r?.[elder],reduction)?.overTime;if(!over)continue;
          best[0]=Math.max(best[0],Math.min(25,over[0]));best[1]=Math.max(best[1],Math.min(25,over[1]));
          best[2]=Math.max(best[2],over[2]);best[3]=Math.max(best[3],Math.min(46,over[3]));
        }
        let rate=0;
        for(const [code,count] of members){
          const entry=units[code][target];
          let unitRate=count*rateAt(entry.s?.[elder],reduction);
          const role=roleAt(entry.r?.[elder],reduction);
          if(amplification&&role){
            const own=role.atHit,share=role.share;
            const magic=(.9+.01*best[0])/(.9+.01*own[0])*(1+.01*best[1])/(1+.01*own[1]);
            const explosive=(.79+.01*best[3])/(.79+.01*own[3]);
            const taken=best[2]/Math.max(1e-9,own[2]);
            const others=kind=>Array.from(effects.sources[kind]).filter(([other])=>other!==code).reduce((sum,[,value])=>sum+value,0);
            const attackDamage=1+others("allyAttackDamage")/100;
            const speedNow=units[code].speed;
            const speedFactor=speedNow?Math.min(5,speedNow+others("allyAttackSpeed")/100)/speedNow:1;
            const mix=share[0]*attackDamage+share[1]+share[2]*Math.max(1,magic)+share[3]*Math.max(1,explosive)+share[4];
            unitRate*=mix*Math.max(1,taken)*speedFactor;
          }
          rate+=unitRate;
        }
        const net=rate-enemy.regen/enemy.hp;
        result={seconds:net>0?1/net:null,reduction,averageBreak,stunUptime:effects.stunUptime,slow:effects.slow};
        lifetime=result.seconds?(target==="line"?result.seconds*.5:result.seconds):lifetime;
      }
      return result;
    }

    const soloLine=code=>{
      const seconds=elders.map(elder=>units[code]?.line?.s?.[elder]?.[levels.indexOf(158)]).filter(finite);
      return seconds.length===elders.length?seconds.reduce((sum,value)=>sum+value,0)/seconds.length:null;
    };
    // 주딜은 초월·불멸·영원·제한급 최상위(자료 mainTiers, 신비는 신비함을 켠 경우만 후보로 들어온다)에서 단독 라인 시간이 기준 이하인 유닛이다.
    const mainTiers=new Set(Array.isArray(data.mainTiers)&&data.mainTiers.length?data.mainTiers:upperTiers);
    const mainEligible=code=>Boolean(units[code])&&mainTiers.has(tierOf(code))&&finite(soloLine(code))&&soloLine(code)<=(data.mainLineSecondsLimit||360);
    // 특강으로 피해 방향이 바뀌는 유닛(자료 traitDirections): 보유 패에 표식 유닛이 있으면 그 방향으로 본다(예: 시키의 함대가 있으면 금사자 시키는 물딜).
    const traitDirections=(Array.isArray(data.traitDirections)?data.traitDirections:[]).filter(row=>typeof row?.rawcode==="string"&&typeof row.markerRawcode==="string"&&(row.direction==="physical"||row.direction==="magic"));
    const directionFor=(code,owned)=>traitDirections.find(row=>row.rawcode===code&&(owned?.get(row.markerRawcode)||0)>0)?.direction??units[code]?.direction;
    // 덱 방향: 방깎 158 라인 처리 속도를 물딜·마딜로 나눠 큰 쪽. owned는 특강 표식을 찾을 전체 보유 패다.
    function directionOf(counts,owned=counts){
      let physical=0,magic=0;
      for(const [code,count] of counts){const seconds=soloLine(code);if(!seconds)continue;const direction=directionFor(code,owned);if(direction==="physical")physical+=count/seconds;else if(direction==="magic")magic+=count/seconds;}
      return physical>=magic?"physical":"magic";
    }
    const deficit={time:(value,target)=>finite(target)&&target>0?(finite(value)?Math.min(2,Math.max(0,value/target-1)):2):0,
      amount:(value,target)=>finite(target)&&target>0?Math.min(1,Math.max(0,1-value/target)):0};

    // 진단: 오로성이 판별되면 그 오로성, 아니면 세 오로성 평균. 기준은 같은 방향 클리어 기록 중앙값이다.
    function assess(input,options){
      const counts=countsOf(input),elder=elders.includes(options?.elder)?options.elder:null,used=elder?[elder]:elders;
      const direction=options?.direction==="physical"||options?.direction==="magic"?options.direction:directionOf(counts);
      const threshold=(elder?data.thresholds.byElder?.[elder]?.[direction]:null)||data.thresholds[direction];
      const average=(target,key)=>{const values=used.map(item=>teamTime(target,item,counts)?.[key]);return values.every(finite)?values.reduce((sum,value)=>sum+value,0)/values.length:null;};
      const effects=areaEffects(counts,elder),main=options?.main??null;
      const metrics={line:average("line","seconds"),boss:average("boss","seconds"),enraged:average("enraged","seconds"),armor:average("line","reduction"),
        slow:effects.slow,stunUptime:effects.stunUptime,stunUnits:effects.stunUnits,remainingMove:(1-Math.min(95,effects.slow)/100)*(1-effects.stunUptime),
        // 보잡도 스턴과 같이 전설 이상만 센다(희귀 이하는 65라운드 보스·광폭화를 거의 잡지 못한다).
        bossKillers:Array.from(counts).filter(([code])=>units[code]?.bossKiller&&stunTiers.has(units[code].tier)).reduce((sum,[,count])=>sum+count,0),
        // 끝딜(전체체력 N% 피해)·단일(단일 대상 퍼센트 피해) 유닛 수. 전설 이상만 센다.
        finishers:Array.from(counts).filter(([code])=>units[code]?.finisher&&stunTiers.has(units[code].tier)).reduce((sum,[,count])=>sum+count,0),
        finisherOrSingle:Array.from(counts).filter(([code])=>(units[code]?.finisher||units[code]?.single)&&stunTiers.has(units[code].tier)).reduce((sum,[,count])=>sum+count,0)};
      const gaps={line:deficit.time(metrics.line,threshold?.line?.median),boss:deficit.time(metrics.boss,threshold?.boss?.median),enraged:deficit.time(metrics.enraged,threshold?.enraged?.median),
        slow:deficit.amount(metrics.slow,threshold?.slow?.median),stun:deficit.amount(metrics.stunUptime,threshold?.stunUptime?.median),
        armor:direction==="physical"?deficit.amount(metrics.armor,threshold?.armor?.median):0,
        bossKiller:metrics.bossKillers>=1||main&&units[main]?.bossKiller?0:1};
      return {elder,direction,metrics,threshold,gaps,score:Object.values(gaps).reduce((sum,value)=>sum+value,0)};
    }

    // 단계별 추천(2026-11-29): 앞으로 나올 패를 알 수 없으므로 덱 전체를 정하지 않고 지금 할 한 단계만 고른다.
    // - 주딜(주딜 조건을 채우는 상위 유닛)이 없으면 지금 패에서 가장 빨리 만드는 주딜 후보만 고른다(역할 유닛은 고르지 않는다).
    // - 주딜이 있으면(여러 기여도 된다) 지금 보유 유닛을 기준과 비교해 부족한 역할 하나를 고르고(딜 외 역할을 먼저, 물딜은 방깎·스턴, 마딜은 스턴·이감, 보잡은 그 뒤),
    //   그 역할을 의미 있게 줄이는 유닛 중 남은 조합 비용이 가장 낮은 유닛을 고른다. 라인딜이 가장 부족하면 같은 방향의 다른 주딜급 딜러도 후보다.
    // candidates: [{rawcode,cost}] (cost는 지금 패 기준 남은 조합 비용, 호출 쪽 계산). 이미 가진 유닛은 counts에 있다.
    const roleOrder=["bossKiller","line","stun","slow","armor","boss","enraged"];
    function nextStep(options){
      const counts=countsOf(options?.counts),candidates=(options?.candidates||[]).filter(row=>typeof row?.rawcode==="string"&&finite(row.cost)&&row.cost>=0&&units[row.rawcode]);
      const upperLimit=Number.isSafeInteger(options?.upperLimit)?options.upperLimit:Infinity,poolSize=Number.isSafeInteger(options?.poolSize)&&options.poolSize>0?options.poolSize:3;
      // 주딜 후보 수(고를 수 있는 주딜 덱)는 역할 후보 묶음 크기와 따로 둔다.
      const mainCount=Number.isSafeInteger(options?.mainCount)&&options.mainCount>0?options.mainCount:3;
      // 유닛 하나는 덱 자리(인구)를 차지하므로 비용에 자리 비용을 더하고, 그 역할을 조금만 줄이는 유닛은 고르지 않는다.
      const slotCost=finite(options?.slotCost)&&options.slotCost>=0?options.slotCost:8,minimumGain=finite(options?.minimumGain)&&options.minimumGain>=0?options.minimumGain:.05;
      const upperCount=deck=>Array.from(deck).filter(([code])=>upperTiers.has(tierOf(code))).reduce((sum,[,count])=>sum+count,0);
      // 묶음당 최대 수(예: 초월 영웅과 니카는 덱 전체 1기). 이미 가진 수까지 센다.
      const groups=(options?.limitedGroups||[]).map(group=>({set:new Set(group?.rawcodes||[]),maximum:Number.isSafeInteger(group?.maximum)?group.maximum:Infinity}));
      const groupAllows=code=>groups.every(group=>!group.set.has(code)||Array.from(counts).filter(([other])=>group.set.has(other)).reduce((sum,[,count])=>sum+count,0)+1<=group.maximum);
      const allowed=row=>!counts.has(row.rawcode)&&groupAllows(row.rawcode)&&(!upperTiers.has(tierOf(row.rawcode))||upperCount(counts)+1<=upperLimit);
      const elder=options?.elder,mains=Array.from(counts.keys()).filter(mainEligible).sort((a,b)=>soloLine(a)-soloLine(b));
      if(!mains.length){
        const ranked=candidates.filter(row=>mainEligible(row.rawcode)&&allowed(row)).sort((a,b)=>a.cost-b.cost||soloLine(a.rawcode)-soloLine(b.rawcode));
        return {phase:"main",mains:[],role:null,pick:null,pool:[],mainCandidates:ranked.slice(0,mainCount).map(row=>({rawcode:row.rawcode,cost:row.cost}))};
      }
      // 방향(물딜·마딜 기준)은 가진 주딜들의 라인 처리 속도로 정한다. 특강 표식은 전체 보유 패에서 찾는다.
      const settings={elder,main:mains[0],direction:directionOf(new Map(mains.map(code=>[code,counts.get(code)])),counts)};
      const current=assess(counts,settings),trials=new Map();
      const trial=code=>{if(!trials.has(code)){const deck=new Map(counts);deck.set(code,1);trials.set(code,assess(deck,settings));}return trials.get(code);};
      // 주딜이 있으면 50라운드 안팎까지는 버티므로 딜 외 역할(보잡·스턴·이감·방깎)의 부족분을 먼저 채우고, 라인·보스·광폭화 딜은 그 뒤에 본다(사용자 지정).
      const damageRoles=new Set(["line","boss","enraged"]);
      // 딜 외 역할 안에서도 물딜은 방깎·스턴, 마딜은 스턴·이감을 먼저 채운다. 보잡 부족분은 보잡 유닛 유무(0 또는 1)라 다른 역할보다 늘 크게 잡히고
      // 주딜도 보스를 어느 정도 잡으므로 이감 뒤로 미룬다(사용자 지정). 같은 단계 안에서는 더 부족한 역할부터 본다.
      const supportStage=current.direction==="physical"?{armor:0,stun:0,slow:1,bossKiller:2}:{stun:0,slow:0,armor:0,bossKiller:2};
      const stage=key=>damageRoles.has(key)?3:supportStage[key]??2;
      const roles=Object.keys(current.gaps).filter(key=>current.gaps[key]>1e-9).sort((a,b)=>stage(a)-stage(b)||current.gaps[b]-current.gaps[a]||roleOrder.indexOf(a)-roleOrder.indexOf(b));
      const usable=candidates.filter(allowed);
      // 딜 역할(라인·보스·광폭화)은 덱 방향과 같은 딜러만 후보로 둔다(물딜 덱의 방깎은 마딜에 의미가 없다). 이감·스턴·방깎·보잡 역할은 방향을 가리지 않는다.
      const sameDirection=row=>{const direction=directionFor(row.rawcode,counts);return !direction||direction===current.direction;};
      // 단일·끝딜은 필수 역할이 아니다. 마딜 덱에 아직 없으면 단일·끝딜 유닛의 비용을 조금 낮게 본다(마딜 보조에 단일·끝딜이 많다).
      const prefer=code=>current.direction==="magic"&&!(current.metrics.finisherOrSingle>0)&&(units[code]?.finisher||units[code]?.single)&&stunTiers.has(tierOf(code))?1.15:1;
      for(const role of roles){
        const rows=(damageRoles.has(role)?usable.filter(sameDirection):usable).map(row=>{const after=trial(row.rawcode);return {...row,roleGain:current.gaps[role]-after.gaps[role],gain:current.score-after.score,after};}).filter(row=>row.roleGain>=minimumGain);
        if(!rows.length)continue;
        const strongest=Math.max(...rows.map(row=>row.roleGain));
        const pool=rows.filter(row=>row.roleGain>=Math.max(minimumGain,strongest*.3))
          .sort((a,b)=>(a.cost+slotCost)/prefer(a.rawcode)-(b.cost+slotCost)/prefer(b.rawcode)||b.roleGain-a.roleGain||b.gain-a.gain||a.rawcode.localeCompare(b.rawcode));
        const entry=row=>({rawcode:row.rawcode,cost:row.cost,gain:Number(row.roleGain.toFixed(4)),roles:[role]});
        return {phase:"role",mains,role,current,after:pool[0].after,pick:entry(pool[0]),pool:pool.slice(0,poolSize).map(entry),mainCandidates:[]};
      }
      // 콰트로 미션처럼 정해진 유닛을 채워야 하면(fallbackRole), 역할을 줄이는 후보가 없어도 남은 조합 비용이 가장 낮은 후보를 고른다.
      const fallbackRole=typeof options?.fallbackRole==="string"&&/^[a-z]{1,16}$/.test(options.fallbackRole)?options.fallbackRole:null;
      if(fallbackRole&&usable.length){
        const pool=usable.slice().sort((a,b)=>a.cost-b.cost||a.rawcode.localeCompare(b.rawcode)).slice(0,poolSize).map(row=>({rawcode:row.rawcode,cost:row.cost,gain:0,roles:[fallbackRole]}));
        return {phase:"role",mains,role:fallbackRole,current,after:trial(pool[0].rawcode),pick:pool[0],pool,mainCandidates:[]};
      }
      return {phase:"done",mains,role:null,current,after:current,pick:null,pool:[],mainCandidates:[]};
    }

    return {teamTime,assess,nextStep,areaEffects,mainEligible,soloLine,unit:code=>units[code]||null};
  }
  return {create,upperTiers};
});
