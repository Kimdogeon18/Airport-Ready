import fs from 'node:fs'
import assert from 'node:assert/strict'
import {partyBlocks,matchPartyPassengers,partySeatMatches} from '../../viewer/party.js'
import {findCandidates,scoreWeights,seatScore} from '../src/seats/seatScoring.js'
const source=fs.readFileSync(new URL('../../viewer/seat-data.js',import.meta.url),'utf8').trim()
const layouts=JSON.parse(source.slice('window.SEAT_DATA = '.length,-1)).layouts
let seed=20261129
const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n}
const allowedBits=keys=>(keys.includes('pet')?1:0)|(keys.includes('accessible')?2:0)|(keys.includes('exitRow')?8:0)
const keys=['window','aisle','legroom','front','bulkhead','bassinet','accessible','pet','exitRow']
const patterns=[[1],[2],[1,1],[3],[2,1],[1,1,1],[4],[2,2],[3,1],[2,1,1],[1,1,1,1]]
const report={layouts:layouts.length,cases:0,feasible:0,misses:[],unexpected:0,violations:0,oldViolations:0,returned:0,oldMs:0,newMs:0,scoreCompared:0,scoreImproved:0,scoreWorse:0,fullSearchChecks:0,fullSearchMisses:[]}
function fits(seat,request){return seat && !(seat[2]&~allowedBits(request)) && request.every(k=>partySeatMatches(seat,k))}
for(const layout of layouts){
 const cabins=[...new Set(layout.rows.map(r=>r[1]))].filter(c=>['Y','V'].includes(c))
 for(let c=0;c<44;c++){
  const cabin=cabins[c%cabins.length],pattern=patterns[c%patterns.length],size=pattern.reduce((a,b)=>a+b,0)
  const requests=Array.from({length:size},()=>random(3)===0?[]:[keys[random(keys.length)]])
  const location={sameRow:!!random(2),sameDeck:!!random(2)},weights=scoreWeights([['quiet'],['lav'],['door'],['quiet','lav','door']][c%4])
  const blocks=partyBlocks(layout,cabin,size,true)
  let t=performance.now();const old=matchPartyPassengers(layout,blocks,pattern,requests,{...location,exampleOnly:true});report.oldMs+=performance.now()-t
  t=performance.now();const newer=findCandidates(layout,cabin,pattern,requests,location,weights);report.newMs+=performance.now()-t
  report.cases++;if(old)report.feasible++
  if(old){
   const seats=[];for(const block of old.example)block.ids.forEach((id,i)=>seats[block.people[i]]=id)
   if(new Set(seats).size!==size || seats.some((id,i)=>!fits(layout.seats[id],requests[i])))report.oldViolations++
  }
  if(old&&!newer.length)report.misses.push({layout:layout.title,cabin,pattern,requests,location,old:old.example.map(b=>b.ids)})
  if(!old&&newer.length)report.unexpected++
  for(const pick of newer){
   report.returned++
   try{
    assert.equal(new Set(pick.seats).size,size)
    pick.seats.forEach((id,i)=>assert.ok(fits(layout.seats[id],requests[i])))
    if(location.sameRow)assert.equal(new Set(pick.example.map(b=>b.row.joinKey)).size,1)
    else if(location.sameDeck)assert.equal(new Set(pick.example.map(b=>b.row.deck)).size,1)
   }catch{report.violations++}
  }
  if(old&&newer.length){
   report.scoreCompared++
   const ids=old.example.flatMap(b=>b.ids),score=ids.reduce((a,id)=>a+seatScore(layout.seats[id],weights),0)/size
   if(newer[0].score>score+0.051)report.scoreImproved++
   if(newer[0].score<score-0.051)report.scoreWorse++
  }
  // For one contiguous block, enumerate every passenger assignment without pruning.
  if(pattern.length===1){
   let best=-Infinity
   function assign(ids,index,used){
    if(index===ids.length){best=Math.max(best,ids.reduce((a,id)=>a+seatScore(layout.seats[id],weights),0)/size);return}
    for(let person=0;person<size;person++)if(!(used&(1<<person))&&fits(layout.seats[ids[index]],requests[person]))assign(ids,index+1,used|(1<<person))
   }
   for(const b of blocks[size])assign(b.ids,0,0)
   if(best!==-Infinity){report.fullSearchChecks++;if(!newer.length||newer[0].score<best-0.051)report.fullSearchMisses.push({layout:layout.title,pattern,requests,best,actual:newer[0]?.score})}
  }
 }
}
const synthetic={rows:[],seats:{}}
for(let row=1;row<=41;row++){
 synthetic.rows.push([row,'Y',['AB'],1])
 synthetic.seats[row+'A']=[0,1,0,row<=40?100:20,100,1,1,100]
 synthetic.seats[row+'B']=[0,row<=40?1:2,0,row<=40?100:20,100,1,1,100]
}
const requests=[['window'],['aisle']],location={sameRow:true,sameDeck:true}
const old=matchPartyPassengers(synthetic,partyBlocks(synthetic,'Y',2,true),[2],requests,{...location,exampleOnly:true})
report.synthetic={old:old?.example.map(b=>b.ids),new:findCandidates(synthetic,'Y',[2],requests,location,scoreWeights(['lav'])).length}
assert.equal(report.misses.length,0,JSON.stringify(report.misses.slice(0,2)))
assert.equal(report.violations,0)
assert.equal(report.oldViolations,0)
assert.equal(report.unexpected,0)
assert.equal(report.fullSearchMisses.length,0)
assert.ok(report.synthetic.new>0)
console.log(JSON.stringify({...report,misses:report.misses.length},null,2))
