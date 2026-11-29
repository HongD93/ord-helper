// 유닛 전투 형태(같은 유닛의 다른 형태)와 특강 변신 기준 판정, 보조 교체가 쓰는 원본 목표 판정만 남긴 모듈이다.
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;root.OrdNightmareRecords=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const list=value=>Array.isArray(value)?value:[];
const residualGoalTiers=new Set(["흔함","안흔함","특별","희귀"]),goalProjectionPolicy="exclude_low_tier_residual_final_goals";
const goalTier=value=>{const tier=typeof value==="string"?value:value?.catalogTier??value?.tier??value?.sourceTier;return ({"특별함":"특별","희귀함":"희귀"})[tier]||tier;};
const isResidualGoalTier=value=>residualGoalTiers.has(goalTier(value));
const evidenceHash=value=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value),nativeRunId=value=>typeof value==="string"&&/^auto-\d{8}T\d{13}Z-[a-f0-9]{16}$/.test(value);
const verifiedNativeCount=entry=>{const proof=entry?.quantityEvidence;return entry?.countVerified===true&&entry.countMeaning==="verified_native_quantity"&&proof?.kind==="verified_native_last_active_quantity"&&proof.sourceProvider==="local-native"&&proof.sourceCountVerified===true&&nativeRunId(proof.canonicalRunId)&&evidenceHash(proof.automaticRunSha256)&&evidenceHash(proof.finalInventorySha256)&&evidenceHash(proof.catalogMapHash)&&proof.rawcode===entry.rawcode&&proof.count===entry.count&&Number.isSafeInteger(entry.count)&&entry.count>0&&entry.count<=1000000;};
const verifiedCount=verifiedNativeCount;
const entryCount=entry=>verifiedCount(entry)?entry.count:1;
function combatForms(catalog){
 const identities=catalog?.combatInventory,hash=catalog?.map?.sha256;
 return identities?.schemaVersion===1&&evidenceHash(hash)&&identities.mapSha256===hash&&identities.canonicalByRawcode||null;
}
const canonicalForm=(forms,rawcode)=>forms&&Object.hasOwn(forms,rawcode)?forms[rawcode]:rawcode;
const combatCanonicalRawcode=(catalog,rawcode)=>canonicalForm(combatForms(catalog),rawcode);
function verifiedLocalSource(value,mapHash){
 const proof=value?.localNativeProof,roster=list(proof?.roster),ids=value?.recordIds||value?.sourceRecordIds,urls=value?.urls||value?.sourceUrls;
 if(value?.sourceProvider!=="local-native"||value.sourceOutcome!=="local_native_victory_confirmed"||proof?.schemaVersion!==1||proof.kind!=="verified_native_clear"||!nativeRunId(proof.canonicalRunId)||![proof.automaticRunSha256,proof.clearRecordSha256,proof.finalInventorySha256,proof.catalogMapHash].every(evidenceHash)||mapHash!==undefined&&proof.catalogMapHash!==mapHash||proof.nativeVictoryConfirmed!==true||proof.terminalRound!==65||!roster.length||!Array.isArray(ids)||ids.length!==1||ids[0]!=="local-"+proof.canonicalRunId||!Array.isArray(urls)||urls.length||value.sourceUrl!=null)return false;
 const versions=value.versions||(value.version?[value.version]:[]);
 if(typeof proof.versionNumber!=="string"||!/^\d+\.\d{3}$/.test(proof.versionNumber)||versions.length!==1||versions[0].number!==proof.versionNumber||versions[0].variant!==proof.variant||versions[0].numericVerified!==true||versions[0].sourceNumericVersionVerified!==true||versions[0].source!=="verified_native_loaded_map"||versions[0].assumedByUser===true||versions[0].datePolicyApplied===true)return false;
 const terminal=Date.parse(proof.terminalObservedAt),active=Date.parse(proof.lastActiveObservedAt);
 if(!Number.isFinite(terminal)||!Number.isFinite(active)||terminal<active||terminal-active>2000)return false;
 const expected=new Map();for(const entry of roster){if(typeof entry?.rawcode!=="string"||!/^[A-Za-z0-9]{4}$/.test(entry.rawcode)||!Number.isSafeInteger(entry.count)||entry.count<1||entry.count>1000000||expected.has(entry.rawcode))return false;expected.set(entry.rawcode,entry.count);}
 const entries=list(value.mapping||value.entries).filter(entry=>!["context_only","excluded_summon"].includes(entry.status)),actual=new Map();
 for(const entry of entries){const quantity=entry.quantityEvidence;if(!verifiedNativeCount(entry)||quantity.canonicalRunId!==proof.canonicalRunId||quantity.automaticRunSha256!==proof.automaticRunSha256||quantity.finalInventorySha256!==proof.finalInventorySha256||quantity.catalogMapHash!==proof.catalogMapHash||actual.has(entry.rawcode))return false;actual.set(entry.rawcode,entry.count);}
 return actual.size===expected.size&&Array.from(expected).every(([code,count])=>actual.get(code)===count);
}
function reviewedTraitAnchor(catalog,combat,rawcode){
 const transformations=catalog?.progressTransformations,mapHash=catalog?.map?.sha256,scriptHash=combat?.map?.scriptSha256;
 if(transformations?.schemaVersion!==1||transformations.sourceVerified!==true||!evidenceHash(mapHash)||combat?.map?.sha256!==mapHash||transformations.mapSha256!==mapHash||!evidenceHash(scriptHash)||transformations.jassSha256!==scriptHash||combat?.sources?.["war3map.j"]?.sha256!==scriptHash)return null;
 const matches=list(transformations.entries).filter(entry=>entry.resultRawcode===rawcode);if(matches.length!==1)return null;
 const entry=matches[0],review=entry.anchorRoleReview,source=entry.sourceRawcode,profile=combat.units?.[source],target=combat.units?.[rawcode],curated=combat.curatedStrategyProfiles?.units?.[source],role=profile?.damage?.reviewedAnchorRole;
 if(entry.sourceVerified!==true||source===rawcode||typeof source!=="string"||!/^[A-Za-z0-9]{4}$/.test(source)||typeof rawcode!=="string"||!/^[A-Za-z0-9]{4}$/.test(rawcode)||!list(catalog.units).some(unit=>unit.rawcode===source&&unit.playable===true)||!list(catalog.units).some(unit=>unit.rawcode===rawcode&&unit.playable===true)||profile?.verified!==true||target?.verified!==true||profile.verificationKind!=="native"||target.verificationKind!=="native"||curated?.verificationKind!=="native"||curated.finalAnchorEligible!==true||!["lineDamage","bossDamage"].some(key=>curated[key]?.assessment==="main")||!["physicalDps","magicDps","hybridDps"].includes(role))return null;
 const sourceReview=review?.sourceReview,identifier=value=>typeof value==="string"&&/^[A-Za-z_][A-Za-z0-9_]*$/.test(value);
 if(review?.sourceVerified!==true||review.roleOnly!==true||review.numericInheritance!==false||review.reviewedAnchorRole!==role||!identifier(review.sharedAttackFunction)||!identifier(review.sourceFunction)||!Number.isSafeInteger(review.sourceLine)||review.sourceLine<1||sourceReview?.type!=="script"||sourceReview.source!=="war3map.j"||!Array.isArray(sourceReview.lines)||sourceReview.lines.length!==2||!sourceReview.lines.every(line=>Number.isSafeInteger(line)&&line>0)||sourceReview.lines[0]>review.sourceLine||sourceReview.lines[1]<review.sourceLine||typeof sourceReview.quote!=="string")return null;
 const codeHex=code=>Array.from(code).map(char=>char.charCodeAt(0).toString(16).padStart(2,"0")).join("").toUpperCase(),quote=sourceReview.quote;
 if(!quote.includes("function "+review.sourceFunction+" takes")||!quote.includes("call w5($"+codeHex(source)+",function "+review.sharedAttackFunction+")")||!quote.includes("call w5($"+codeHex(rawcode)+",function "+review.sharedAttackFunction+")"))return null;
 const types=new Set(list(target.damage?.explicitTypes));if(role==="magicDps"&&!types.has("magic")||role==="physicalDps"&&!types.has("physical")||role==="hybridDps"&&(!types.has("physical")||!types.has("magic")))return null;
 return {role,sourceRawcode:source,review};
}
function finalGoalProjection(mapping){const excluded=new Map();for(const entry of list(mapping))if(isResidualGoalTier(entry)){const previous=excluded.get(entry.rawcode),count=entryCount(entry);if(!previous||count>previous.count)excluded.set(entry.rawcode,{rawcode:entry.rawcode,count,tier:goalTier(entry),reason:"lower_tier_residual"});}return {schemaVersion:1,policy:goalProjectionPolicy,excluded:Array.from(excluded.values()).sort((a,b)=>String(a.rawcode).localeCompare(String(b.rawcode))),sourceMappingPreserved:true,clearOutcomeTransferred:false};}
const validRecordIds=value=>list(value).length>0&&value.every(id=>typeof id==="string"&&id.trim().length>0&&id.length<=120);
const validRecordUrls=value=>list(value).length>0&&value.every(url=>typeof url==="string"&&url.length<=4096&&/^https?:\/\/[^/\s?#]+(?:[/?#][^\s]*)?$/i.test(url));
function originalClearTemplate(template,catalog){
 const evidence=template?.sourceEvidence;
 const provenance=template?.recordPresenceGoals===true&&typeof template.recordId==="string"&&template.id==="record-"+template.recordId&&
  !template.ownedUpgradeId&&evidence?.kind==="clear_record"&&evidence.compositionChanged!==true&&!list(evidence.replacements).length&&
  validRecordIds(evidence.recordIds)&&(validRecordUrls(evidence.urls)||verifiedLocalSource(evidence));
 if(!provenance||!list(evidence.mapping).length)return false;
 const expected=new Map(),actual=new Map(),add=(map,rawcode,count)=>{if(typeof rawcode!=="string"||!Number.isSafeInteger(count)||count<1)return false;map.set(rawcode,Math.max(map.get(rawcode)||0,count));return true;};
 const projection=finalGoalProjection(evidence.mapping);
 if((projection.excluded.length||evidence.goalProjection!==undefined)&&JSON.stringify(evidence.goalProjection)!==JSON.stringify(projection))return false;
 const forms=combatForms(catalog);
 for(const entry of evidence.mapping){if(typeof entry.rawcode!=="string"||!Number.isSafeInteger(entryCount(entry))||entryCount(entry)<1)return false;if(!isResidualGoalTier(entry)&&!add(expected,canonicalForm(forms,entry.rawcode),entryCount(entry)))return false;}
 if(!expected.size)return false;
 const cores=list(template.coreGoals),coreCodes=list(template.coreRawcodes);
 if(cores.length!==coreCodes.length||!cores.every(entry=>coreCodes.includes(entry.rawcode)&&add(actual,entry.rawcode,entry.count)))return false;
 for(const slot of list(template.supportSlots)){if(slot.required===false||list(slot.preferredRawcodes).length!==1||list(slot.alternatives).length||!add(actual,slot.preferredRawcodes[0],slot.count||1))return false;}
 return actual.size===expected.size&&Array.from(expected).every(([rawcode,count])=>actual.get(rawcode)===count);
}
return {originalClearTemplate,isResidualGoalTier,finalGoalProjection,verifiedLocalSource,reviewedTraitAnchor,combatCanonicalRawcode};
});
