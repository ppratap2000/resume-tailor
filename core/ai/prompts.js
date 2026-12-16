/* Prompts for the AI steps. Kept in one place so the web app and the bot
   ask the model exactly the same questions. */

export const factsText = ({ resume, extra, have, jd }) => `RESUME (what the ATS sees)
"""
${resume}
"""

ADDITIONAL TRUE DETAILS FROM THE CANDIDATE (not on the resume yet)
"""
${String(extra || '').trim() || '(none)'}
"""

SKILLS THE CANDIDATE CONFIRMED THEY HAVE: ${(have || []).join(', ') || '(none)'}

JOB DESCRIPTION
"""
${String(jd || '').trim()}
"""`;
export const analysePrompt = facts => `You are a senior technical recruiter in India screening a resume for this job. Be strict and honest.\n\n${facts}\n\nList the job's key requirements (max 10). For each, judge the resume only: "met", "partial" or "missing". Give short evidence from the resume, and a concrete fix (what to add or rephrase if it is true, or what to learn). Return ONLY JSON:\n{"requirements":[{"requirement":"","status":"met|partial|missing","evidence":"","fix":""}],"top_fixes":["the 3 changes that would most improve shortlisting odds"]}`;
export const tailorPrompt = (facts, fixes) => `You are an expert resume writer for tech roles in India. Write a tailored, ATS-friendly resume for this job so the candidate gets shortlisted, using ONLY true information.\n\n${facts}\n\nGAP NOTES FROM SCREENING\n${fixes}\n\nSTRICT RULES\n1. Never invent anything. Use only facts from the RESUME, the ADDITIONAL DETAILS and the CONFIRMED SKILLS. Keep every company, title, date, degree and number exactly as written. No made-up metrics.\n2. Where the candidate's real experience matches a JD requirement, describe it with the JD's exact wording.\n3. SUMMARY: rewrite it for THIS role in 2–3 lines. Start with the candidate's current designation and total years of experience exactly as they appear in the resume: never change the designation, never change the number of years, and never use the JD's job title as the candidate's title. Then cover the strengths, domains and achievements most relevant to this JD, using the JD's keywords only where the candidate's experience truly backs them.\n4. SKILLS: grouped lines (e.g. Languages, Frontend, Backend, AI/LLM, Cloud/DevOps, Databases), with JD-relevant skills first.\n5. EXPERIENCE: reverse chronological. Most relevant bullets first in each role. Each bullet starts with "- " and a past-tense action verb, and keeps any numbers. Fold relevant additional details into the right role or PROJECTS.\n6. Format: plain single-column text. Line 1: name. Line 2: the candidate's current designation exactly as written in the resume (never the JD's job title); omit this line if the resume states none. Line 3: contact details separated by \" | \". Each job line exactly as \"Title, Company | Start – End\", projects as \"Project name | Year\", education as \"Degree, Institution | Year\". In SKILLS, each line as \"Group: skill, skill\". Headings in capitals on their own line, only from SUMMARY, SKILLS, EXPERIENCE, PROJECTS, EDUCATION, CERTIFICATIONS (only those with content). No tables, columns, emojis or symbols.\n7. Keep it to 1–2 pages (about 450–850 words).\n\nReturn ONLY JSON: {"resume":"full resume text with \\n line breaks","company":"the hiring company's name from the JD, or empty if not stated","changes":["each meaningful change"],"gaps":["JD requirements still not honestly covered, each with a one-line interview tip"]}`;
export const EXTRACT = 'Extract the job posting. Return ONLY JSON: {"found":true,"title":"","company":"the hiring company","location":"","jd":"the full job description: about the role, responsibilities, requirements and nice-to-haves, copied verbatim as plain text with \\n line breaks"}. Leave out navigation, ads, similar jobs and sign-in text. If there is no job posting (for example a login page), return {"found":false}.';
