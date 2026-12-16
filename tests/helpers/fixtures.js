/* Sample data for tests. Made-up person and job. */

export const RESUME = `Asha Verma
Senior Software Engineer
asha.verma@example.com | +91 98765 43210 | linkedin.com/in/ashaverma | Pune
SUMMARY
Senior Software Engineer with 6 years of experience building React and Node.js products for fintech clients.
SKILLS
Languages: JavaScript, TypeScript, Python
Frontend: React, Next.js, Redux
Cloud/DevOps: AWS, Docker, CI/CD
EXPERIENCE
Senior Software Engineer, Finlytics | Jan 2022 – Present
- Built a React dashboard used by 12,000 advisors, cutting report time by 40%.
- Led migration of 3 services to Docker on AWS.
Software Engineer, Paycraft | Jul 2019 – Dec 2021
- Developed REST APIs in Node.js serving 2M requests a day.
PROJECTS
Budget Bot | 2023
- Built a Telegram bot with Python and FastAPI.
EDUCATION
B.E., Computer Engineering, Pune University | 2019`;

export const JD = `Senior Frontend Engineer – Bengaluru
We need 5+ years of experience with React, TypeScript and Next.js.
Requirements:
- Build dashboards with React and Redux
- Deploy on AWS with Docker and CI/CD pipelines
- Experience with GraphQL and Kubernetes
- Mentor junior engineers
Nice to have: Python, LLM tooling. Dashboards dashboards pipelines pipelines.`;

/* A tailored resume as the AI would return it. */
export const TAILORED = RESUME.replace('Senior Software Engineer with 6 years', 'Senior Software Engineer with 6 years of React, TypeScript and Next.js experience; 6 years');
