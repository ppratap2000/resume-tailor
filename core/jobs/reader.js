/* Reads a job page as plain text through a reader service, and spots login walls.
   fetchFn is injectable for tests. */

export async function readPage(url, fetchFn = fetch){
  const r = await fetchFn('https://r.jina.ai/' + url, { headers: { Accept: 'text/plain' } });
  if(!r.ok) throw new Error('page reader returned ' + r.status);
  const t = (await r.text()).slice(0, 30000), n = t.split(/\s+/).length;
  if(n < 120 || (n < 400 && /authwall|sign in to view|join linkedin|join now to see/i.test(t))) throw new Error('the page is blocked or empty');
  return t;
}
