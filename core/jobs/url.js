/* Job links: one canonical URL per posting, and one key per job for de-duplication. */

/* LinkedIn search, collection and /jobs/view/ links -> https://www.linkedin.com/jobs/view/<id> */
export function normUrl(u){
  u = u.trim(); if(!/^https?:\/\//i.test(u)) u = 'https://' + u;
  if(/linkedin\.com/i.test(u)){ const m = u.match(/currentJobId=(\d+)/) || u.match(/\/jobs\/view\/(?:[^\/?#]*-)?(\d{6,})/); if(m) return 'https://www.linkedin.com/jobs/view/' + m[1]; }
  return u;
}

/* Same job, different link forms: LinkedIn links share the job id; other links drop tracking and fragments. */
export function jobKey(u) {
  const li = /linkedin\.com.*?(?:currentJobId=|\/jobs\/view\/(?:[^\/?#]*-)?)(\d{6,})/i.exec(u);
  if (li) return 'linkedin:' + li[1];
  return u.replace(/#.*$/, '').replace(/[?&]utm_[^&]*/g, '').replace(/\/+$/, '').toLowerCase();
}
