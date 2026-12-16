/* Keyword engine: pulls the terms that matter out of a job description
   and checks whether a resume mentions them (with synonyms, e.g. "k8s" = "kubernetes"). */

export const DICT = ['python','typescript','javascript','java','golang','c#','.net','react','next.js','angular','vue','node.js','express','nestjs','fastapi','django','flask','spring boot','graphql','rest apis','microservices','postgresql','mysql','mongodb','redis','kafka','rabbitmq','elasticsearch','aws','azure','gcp','docker','kubernetes','terraform','ci/cd','github actions','jenkins','linux','git','jest','cypress','playwright','unit testing','html','css','tailwind','redux','llm','generative ai','rag','vector database','pgvector','pinecone','faiss','chroma','embeddings','langchain','langgraph','llamaindex','openai api','prompt engineering','fine-tuning','agents','agentic workflows','evals','observability','langfuse','mlops','nlp','machine learning','deep learning','pytorch','tensorflow','hugging face','semantic search','system design','scalability','security','oauth','jwt','agile','scrum','mentoring','stakeholder management','data structures','sql','nosql','serverless','websockets','figma','power bi','tableau','excel','salesforce','sap','jira'];
export const SYN = {'javascript':['js'],'typescript':['ts'],'node.js':['node','nodejs'],'react':['react.js','reactjs'],'next.js':['nextjs'],'kubernetes':['k8s'],'ci/cd':['cicd','continuous integration'],'llm':['llms','large language model','large language models'],'generative ai':['genai','gen ai'],'rag':['retrieval augmented generation','retrieval-augmented generation'],'rest apis':['rest api','restful'],'postgresql':['postgres'],'vector database':['vector databases','vector db','vector store'],'agents':['ai agents'],'agentic workflows':['agentic workflow','ai workflows','agentic'],'evals':['llm evaluation','evaluation framework','evaluation frameworks'],'fine-tuning':['fine tuning','finetuning'],'openai api':['openai','gpt-4'],'aws':['amazon web services'],'gcp':['google cloud'],'unit testing':['unit tests'],'machine learning':['ml'],'mentoring':['mentored','mentor']};
const STOP = new Set('the a an and or of to in for with on at by from as is are be will we you your our their this that these those have has had it its using use used work working experience years year strong ability skills skill team teams build building plus nice looking role including such other into across within about must should can able etc good excellent knowledge understanding requirements responsibilities preferred required minimum least new more who what where when how all any both each per like well also join company candidate opportunity engineer engineers developer developers hiring looking'.split(' '));
const escRx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rxC = {};
const rx = t => rxC[t] || (rxC[t] = new RegExp('(^|[^a-z0-9+#])(' + [t].concat(SYN[t] || []).map(escRx).join('|') + ')(?=$|[^a-z0-9+#])', 'i'));
export const has = (text, t) => rx(t).test(text);

/* Returns [{t, w}]: weight 2 for known tech terms, 1 for phrases the JD repeats. */
export function keywords(jd){
  const low = jd.toLowerCase(), out = [];
  for(const t of DICT) if(has(low, t)) out.push({t, w:2});
  const words = low.replace(/[^a-z0-9+#./\s-]/g,' ').split(/\s+/).map(w => w.replace(/^[.\-/]+|[.\-/]+$/g,'')).filter(w => w.length > 3 && !STOP.has(w) && !/^\d/.test(w));
  const c = {};
  words.forEach((w,i) => { c[w] = (c[w]||0) + 1; const n = words[i+1]; if(n) c[w+' '+n] = (c[w+' '+n]||0) + 1; });
  Object.entries(c).filter(([w,n]) => n >= 2 && !out.some(k => k.t === w || (SYN[k.t]||[]).includes(w)) && !DICT.some(d => w.includes(d))).sort((a,b) => b[1]-a[1]).slice(0,10).forEach(([t]) => out.push({t, w:1}));
  return out;
}
