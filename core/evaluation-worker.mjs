const modulePromise = import(`./evaluation.mjs${self.location.search}`);
self.onmessage=async ({data})=>{
  try {
    const {naturalEvaluation,rigEvaluation}=await modulePromise;
    const progress=value=>self.postMessage({progress:value});
    const result=data.mode==='natural'?naturalEvaluation(data,progress):rigEvaluation(data,progress);
    self.postMessage({result});
  } catch(error) { self.postMessage({error:error.message}); }
};
