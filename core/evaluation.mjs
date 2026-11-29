import {simulateLevel, simulateExam} from './seed-engine.js';

const periods = ['pre', 'post', 'overall'];
const weightedScore = (gains,weights) => Math.round(gains.reduce((sum,n,i)=>sum+n*weights[i],0)*1000)/1000;
const scoreThresholds = input => {
  const maximum = Math.round(input.weights.reduce((sum,n)=>sum+n,0)*1000)/1000;
  return {
    satisfied: Number.isFinite(input.satisfied) ? input.satisfied : Math.round(maximum * 400) / 1000,
    excellent: Number.isFinite(input.excellent) ? input.excellent : Math.round(maximum * 750) / 1000
  };
};
const blank = () => ({count:0, pass:0, excellent:0, score:0, gains:Array(9).fill(0)});
const compare = (a,b) => a.pass-b.pass || a.excellent-b.excellent || a.score-b.score;
export const tier = percentile => percentile >= 90 ? 'S' : percentile >= 70 ? 'A' : percentile >= 30 ? 'B' : percentile >= 10 ? 'C' : 'D';
function add(total, gains, rule, thresholds) {
  const score = weightedScore(gains,rule.weights);
  total.count++; total.score = Math.round((total.score+score)*1000)/1000;
  if (score >= thresholds.satisfied) total.pass++;
  if (score >= thresholds.excellent) total.excellent++;
  gains.forEach((n,i) => total.gains[i] += n);
}
function stageAt(input, level) {
  let stage=0;
  while (stage+1<input.route.length && input.route[stage+1].from<=level) stage++;
  return stage;
}
export function validateInput(input) {
  const integer = (x,min,max) => Number.isInteger(x) && x>=min && x<=max;
  if (!integer(input.seed,0,2147483647) || !integer(input.start,1,98) || !integer(input.join,1,input.start) || !integer(input.end,input.start+1,99)) throw Error('请检查种子、入队等级与终点等级');
  if (!['natural','rig'].includes(input.mode)) throw Error('评价方式无效');
  if (!input.route?.length || input.route.length>8 || input.route[0].from!==input.start) throw Error('路线必须从种子当前等级开始，最多八个阶段');
  input.route.forEach((stage,i) => {
    if (!integer(stage.from,input.start,input.end-1) || (i && stage.from<=input.route[i-1].from) || !integer(stage.early,input.start,stage.from)) throw Error('路线等级须依次递增，最早转职等级不能晚于计划等级');
    if (!stage.events || stage.events.length!==input.end-input.start) throw Error('路线成长数据不完整');
  });
  const events=[...input.route.flatMap(r=>r.events), ...input.civilian.events];
  if (events.some(e => !Array.isArray(e.growth) || e.growth.length!==9 || e.growth.some(n=>!Number.isFinite(n)||n<0||n>1000) || !integer(e.guarantee,0,9))) throw Error('成长数据无效');
  if (input.weights.length!==9 || input.weights.some(n=>!Number.isFinite(n)||n<0||n>100) || !input.weights.some(n=>n>0)) throw Error('请设置有效的属性评分规则');
  if ((input.satisfied!==undefined || input.excellent!==undefined) && (!Number.isFinite(input.satisfied) || !Number.isFinite(input.excellent) || input.satisfied<=0 || input.excellent<=input.satisfied)) throw Error('请设置有效的属性评分规则');
  if (input.mode==='rig') {
    if (!input.targets?.length || input.targets.some(t=>!integer(t.stat,0,8)||!integer(t.current,0,999)||!integer(t.target,t.current,999)) || new Set(input.targets.map(t=>t.stat)).size!==input.targets.length) throw Error('请填写一项或多项目标白值，目标不能低于当前');
    if (!integer(input.beam,50,1000) || !integer(input.maxExams,0,200) || !integer(input.perLevel,0,30)) throw Error('搜索预算无效');
  }
  return input;
}
export function naturalTrace(input,seed) {
  const result={pre:blank(),post:blank(),overall:blank()}, thresholds=scoreThresholds(input);
  for(let level=input.start;level<input.end;level++) {
    const event=input.route[stageAt(input,level)].events[level-input.start];
    const step=simulateLevel(seed,event); seed=step.next;
    add(result[level<45?'pre':'post'],step.gains,input,thresholds); add(result.overall,step.gains,input,thresholds);
  }
  return result;
}
export function naturalEvaluation(input, progress=()=>{}) {
  validateInput(input);
  const actual=naturalTrace(input,input.seed), samples=2000;
  const ranks=Object.fromEntries(periods.map(p=>[p,{better:0,equal:0,score:0,gains:Array(9).fill(0)}]));
  // A fixed comparison sample keeps rerunning the same inputs reproducible.
  let random=0x61c88647;
  for(let n=0;n<samples;n++) {
    random^=random<<13; random^=random>>>17; random^=random<<5;
    const other=naturalTrace(input,random&0x7fffffff);
    for(const p of periods) {
      const r=ranks[p], comparison=compare(actual[p],other[p]);
      if(comparison>0) r.better++; else if(!comparison) r.equal++;
      r.score+=other[p].score;
      other[p].gains.forEach((value,i)=>r.gains[i]+=value);
    }
    if(n%100===0) progress({done:n,total:samples});
  }
  for(const p of periods) {
    const r=ranks[p], percentile=100*(r.better+r.equal/2)/samples;
    Object.assign(actual[p], {percentile,tier:actual[p].count?tier(percentile):null, expectedScore:r.score/samples, expectedGains:r.gains.map(n=>n/samples)});
  }
  return {mode:'natural',samples,...actual};
}

function missing(input,gains) { return input.targets.reduce((sum,t)=>sum+Math.max(0,t.target-t.current-gains[t.stat]),0); }
function achieved(input,gains) { return missing(input,gains)===0; }
function gainKey(input,gains) { return input.targets.map(t=>Math.min(gains[t.stat],t.target-t.current)).join(','); }
function rankState(input,a,b) { return a.cost-b.cost || missing(input,a.gains)-missing(input,b.gains) || b.score-a.score; }
function quality(input,state,level) {
  const remaining=input.end-level;
  // shortcut: beam search retains only this many states per level; increase budget to explore more paths.
  return missing(input,state.gains)*5/Math.max(1,remaining) + state.cost;
}
export function rigEvaluation(input, progress=()=>{}) {
  validateInput(input);
  let states=[{seed:input.seed,stage:0,cost:0,gains:Array(9).fill(0),score:0,path:[]}], pruned=false, explored=0;
  for(let level=input.start;level<input.end;level++) {
    const next=new Map(), offset=level-input.start;
    for(const state of states) {
      const options=[{...state,promotion:null}];
      const upcoming=input.route[state.stage+1];
      if(upcoming && level>=upcoming.early) {
        if(upcoming.unlocked || input.route.slice(0,state.stage+1).some(stage=>stage.profession===upcoming.profession)) options.push({...state,stage:state.stage+1,promotion:{profession:upcoming.profession,free:true}});
        else if(state.cost<input.maxExams) {
          const exam=simulateExam(state.seed,100);
          options.push({...state,seed:exam.next,cost:state.cost+1,stage:state.stage+1,promotion:{profession:upcoming.profession,minimum:exam.minimumProbability}});
        }
      }
      for(const option of options) {
        if(input.route[option.stage+1]?.from<=level) continue;
        let seed=option.seed;
        const exams=[];
        for(let count=0; count<=input.perLevel && option.cost+count<=input.maxExams; count++) {
          const stage=input.route[option.stage], regular=simulateLevel(seed,stage.events[offset]);
          const choices=[{profession:stage.profession,ride:stage.ride,result:regular,civilian:false}];
          if(input.allowCivilian && stage.profession!==input.civilian.profession) {
            const result=simulateLevel(seed,input.civilian.events[offset]);
            if(result.rounds>1 && result.gains.some((n,i)=>n!==regular.gains[i])) choices.push({profession:input.civilian.profession,ride:null,result,civilian:true});
          }
          for(const choice of choices) {
            explored++;
            const gains=option.gains.map((n,i)=>n+choice.result.gains[i]);
            const score=Math.round((option.score+weightedScore(choice.result.gains,input.weights))*1000)/1000;
            const candidate={seed:choice.result.next,stage:option.stage,cost:option.cost+count,gains,score,
              path:[...state.path,{level:level+1,profession:choice.profession,ride:choice.ride,civilian:choice.civilian,gains:choice.result.gains,promotion:option.promotion,exams:[...exams]}]};
            const key=`${candidate.seed}|${candidate.stage}|${gainKey(input,gains)}`;
            const previous=next.get(key);
            if(!previous || rankState(input,candidate,previous)<0) next.set(key,candidate);
          }
          if(count===input.perLevel) break;
          const exam=simulateExam(seed,100);
          const candidate=input.examCandidates.find(job=>!input.route.slice(0,option.stage+1).some(r=>r.profession===job.profession));
          if(!candidate) break;
          exams.push({profession:candidate.profession,maximum:exam.minimumProbability-1}); seed=exam.next;
        }
      }
    }
    let list=[...next.values()];
    list.sort((a,b)=>(level+1===input.end ? Number(achieved(input,b.gains))-Number(achieved(input,a.gains)) : 0) || quality(input,a,level+1)-quality(input,b,level+1) || rankState(input,a,b));
    if(list.length>input.beam) pruned=true;
    states=list.slice(0,input.beam);
    progress({done:level-input.start+1,total:input.end-input.start,states:states.length});
    if(!states.length) break;
  }
  const successes=states.filter(s=>s.path.length===input.end-input.start && achieved(input,s.gains)).sort((a,b)=>rankState(input,a,b));
  const best=successes[0];
  if(!best) return {mode:'rig',found:false,pruned,explored};
  const examsAt=steps=>steps.reduce((sum,s)=>sum+s.exams.length+(s.promotion&&!s.promotion.free?1:0),0);
  const pre=examsAt(best.path.filter(s=>s.level<=45)), post=examsAt(best.path.filter(s=>s.level>45));
  const upgrades=input.end-input.start, ratio=best.cost/upgrades;
  return {mode:'rig',found:true,pruned,explored,...best,pre,post,tier:ratio===0?'S':ratio<=0.25?'A':ratio<=0.5?'B':ratio<=1?'C':'D',ratio};
}
