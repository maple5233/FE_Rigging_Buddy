import {naturalEvaluation,rigEvaluation} from './evaluation.mjs';
self.onmessage=({data})=>{
  try {
    const progress=value=>self.postMessage({progress:value});
    const result=data.mode==='natural'?naturalEvaluation(data,progress):rigEvaluation(data,progress);
    self.postMessage({result});
  } catch(error) { self.postMessage({error:error.message}); }
};
