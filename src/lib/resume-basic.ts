import "server-only";
import type { ParsedResume } from "./types";

/**
 * Reads a resume without any AI: finds name, email, phone, skills (from a
 * keyword list), years of experience and a few likely roles. The user checks
 * and edits all of this in a form afterwards, so "good enough" is the goal.
 */

const SKILLS = [
  // Languages
  "JavaScript", "TypeScript", "Python", "Java", "C++", "C#", "C", "Go", "Golang", "Rust", "Ruby", "PHP", "Kotlin",
  "Swift", "Objective-C", "Scala", "R", "MATLAB", "Dart", "Perl", "Bash", "Shell", "SQL", "PL/SQL", "HTML", "CSS",
  "Sass", "Solidity",
  // Frontend
  "React", "React.js", "Next.js", "Redux", "Angular", "Vue", "Vue.js", "Nuxt", "Svelte", "jQuery", "Tailwind",
  "Tailwind CSS", "Bootstrap", "Material UI", "Webpack", "Vite", "React Native", "Flutter", "Ionic",
  // Backend
  "Node.js", "Express", "NestJS", "Django", "Flask", "FastAPI", "Spring", "Spring Boot", "Hibernate", ".NET",
  "ASP.NET", "Laravel", "Rails", "Ruby on Rails", "GraphQL", "REST", "REST APIs", "gRPC", "Microservices",
  "WebSockets", "Kafka", "RabbitMQ",
  // Data & storage
  "MySQL", "PostgreSQL", "Postgres", "MongoDB", "Redis", "SQLite", "Oracle", "SQL Server", "DynamoDB", "Cassandra",
  "Elasticsearch", "Firebase", "Supabase", "Snowflake", "BigQuery", "Redshift", "Databricks",
  // Cloud & DevOps
  "AWS", "Azure", "GCP", "Google Cloud", "Docker", "Kubernetes", "Terraform", "Ansible", "Jenkins", "GitHub Actions",
  "CI/CD", "Linux", "Nginx", "Git", "Vercel", "Heroku",
  // Data science / ML
  "Machine Learning", "Deep Learning", "NLP", "Computer Vision", "TensorFlow", "PyTorch", "Keras", "scikit-learn",
  "Pandas", "NumPy", "Matplotlib", "Spark", "PySpark", "Hadoop", "Airflow", "dbt", "Power BI", "Tableau", "Excel",
  "Looker", "Statistics", "Data Analysis", "Data Visualization", "ETL", "LLM", "Generative AI", "OpenCV",
  // Testing
  "Jest", "Cypress", "Selenium", "Playwright", "JUnit", "Pytest", "Postman",
  // Design & product
  "Figma", "Adobe XD", "Photoshop", "Illustrator", "Sketch", "UI/UX", "Wireframing", "Prototyping",
  "Product Management", "Agile", "Scrum", "Jira", "Confluence",
  // Business
  "SEO", "Digital Marketing", "Content Writing", "Google Analytics", "Salesforce", "SAP", "Tally", "Accounting",
  "Financial Modeling", "Sales", "Business Development", "Recruitment", "Customer Success", "Communication",
  "Leadership", "Project Management",
];

// Skill -> role it points to. The first roles with the most hits win.
const ROLE_HINTS: [RegExp, string][] = [
  [/^(react|react\.js|next\.js|angular|vue|vue\.js|html|css|tailwind|redux|svelte|javascript|typescript)$/i, "Frontend Developer"],
  [/^(node\.js|express|nestjs|django|flask|fastapi|spring|spring boot|java|go|golang|microservices|postgresql|mysql|mongodb|rest apis|graphql)$/i, "Backend Developer"],
  [/^(react native|flutter|kotlin|swift|dart)$/i, "Mobile Developer"],
  [/^(machine learning|deep learning|tensorflow|pytorch|keras|scikit-learn|nlp|computer vision|llm|generative ai)$/i, "Machine Learning Engineer"],
  [/^(pandas|numpy|power bi|tableau|excel|statistics|data analysis|data visualization|sql|looker)$/i, "Data Analyst"],
  [/^(spark|pyspark|hadoop|airflow|dbt|etl|snowflake|bigquery|redshift|databricks|kafka)$/i, "Data Engineer"],
  [/^(aws|azure|gcp|docker|kubernetes|terraform|ansible|jenkins|ci\/cd|github actions|linux)$/i, "DevOps Engineer"],
  [/^(figma|adobe xd|sketch|ui\/ux|wireframing|prototyping|photoshop|illustrator)$/i, "UI/UX Designer"],
  [/^(selenium|cypress|playwright|junit|pytest|postman|jest)$/i, "QA Engineer"],
  [/^(product management|jira|agile|scrum)$/i, "Product Manager"],
  [/^(seo|digital marketing|content writing|google analytics)$/i, "Digital Marketing Executive"],
];

const ROLE_WORDS =
  /\b(engineer|developer|designer|analyst|scientist|manager|consultant|architect|intern|lead|specialist|executive|associate|administrator|tester)\b/i;

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

function findSkills(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const skill of SKILLS) {
    // Single letters like "C" or "R" only count when written in capitals and standalone.
    const caseSensitive = skill.length <= 2;
    const re = new RegExp(`(^|[^A-Za-z0-9+#.])${escapeRe(skill)}(?![A-Za-z0-9+#])`, caseSensitive ? "" : "i");
    if (!re.test(text)) continue;
    const key = skill.toLowerCase().replace(/\.js$/, "").replace(/ css$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(skill);
  }
  return found.slice(0, 30);
}

function suggestRoles(skills: string[], headline: string): string[] {
  const roles: string[] = [];
  if (headline && ROLE_WORDS.test(headline) && headline.length <= 60) roles.push(headline.replace(/[|•·,].*$/, "").trim());
  const counts = new Map<string, number>();
  for (const s of skills) {
    for (const [re, role] of ROLE_HINTS) if (re.test(s)) counts.set(role, (counts.get(role) ?? 0) + 1);
  }
  const fe = counts.get("Frontend Developer") ?? 0;
  const be = counts.get("Backend Developer") ?? 0;
  if (fe >= 2 && be >= 2) counts.set("Full Stack Developer", fe + be);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([r]) => r);
  for (const r of ranked) if (!roles.some((x) => x.toLowerCase() === r.toLowerCase())) roles.push(r);
  if (!roles.length) roles.push("Software Engineer");
  return roles.slice(0, 5);
}

/** Drops the education section so degree dates don't count as work experience. */
function withoutEducation(lines: string[]): string {
  const EDU = /^(education|academic|academics|qualifications?|educational)\b/i;
  const OTHER = /^(experience|work|employment|professional|projects?|skills|technical|certifications?|achievements|awards|summary|profile|internships?|languages|interests|hobbies)\b/i;
  let skip = false;
  const kept: string[] = [];
  for (const l of lines) {
    if (l.length <= 40 && EDU.test(l)) skip = true;
    else if (l.length <= 40 && OTHER.test(l)) skip = false;
    if (!skip) kept.push(l);
  }
  return kept.join("\n");
}

/** Years of full-time-ish experience, from "5+ years" phrases or from date ranges. */
function findYears(text: string): number {
  const stated = [...text.matchAll(/(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b(?:\s+of)?(?:\s+\w+){0,3}?\s+experience/gi)]
    .map((m) => Number(m[1]))
    .filter((n) => n > 0 && n < 45);
  if (stated.length) return Math.max(...stated);

  const now = new Date();
  const month = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
  const point = `(?:${month}\\s*['’]?)?((?:19|20)\\d{2})|(?:(\\d{1,2})/((?:19|20)\\d{2}))`;
  const re = new RegExp(`(?:${point})\\s*(?:-|–|—|to)\\s*(?:(present|current|now|till date|date)|(?:${point}))`, "gi");
  const ranges: [number, number][] = [];
  for (const m of text.matchAll(re)) {
    const sm = m[1] ? MONTHS[m[1].slice(0, 4).toLowerCase()] ?? MONTHS[m[1].slice(0, 3).toLowerCase()] ?? 0 : m[3] ? Number(m[3]) - 1 : 0;
    const sy = Number(m[2] ?? m[4]);
    let end: number;
    if (m[5]) end = now.getFullYear() * 12 + now.getMonth();
    else {
      const em = m[6] ? MONTHS[m[6].slice(0, 4).toLowerCase()] ?? MONTHS[m[6].slice(0, 3).toLowerCase()] ?? 11 : m[8] ? Number(m[8]) - 1 : 11;
      end = Number(m[7] ?? m[9]) * 12 + em;
    }
    const start = sy * 12 + sm;
    if (end > start && end - start < 12 * 45) ranges.push([start, end]);
  }
  if (!ranges.length) return 0;
  // Merge overlaps so two jobs at once don't double count. Education ranges can sneak in; the user can fix it.
  ranges.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [cs, ce] = ranges[0];
  for (const [s, e] of ranges.slice(1)) {
    if (s <= ce) ce = Math.max(ce, e);
    else {
      total += ce - cs;
      [cs, ce] = [s, e];
    }
  }
  total += ce - cs;
  return Math.round((total / 12) * 10) / 10;
}

const CITIES = [
  "Bengaluru", "Bangalore", "Mumbai", "Delhi", "New Delhi", "Gurugram", "Gurgaon", "Noida", "Hyderabad", "Chennai",
  "Pune", "Kolkata", "Ahmedabad", "Jaipur", "Chandigarh", "Indore", "Kochi", "Coimbatore", "Lucknow", "Bhopal",
  "Nagpur", "Surat", "Vadodara", "Thiruvananthapuram", "Mysuru", "Bhubaneswar", "Patna", "Guwahati", "Dehradun",
  "London", "Dubai", "Singapore", "New York", "San Francisco", "Toronto", "Berlin", "Remote",
];

export function parseResumeBasic(text: string): ParsedResume {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const email = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0] ?? "";
  const phone =
    text
      .match(/(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{2,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,5}/g)
      ?.map((p) => p.trim())
      .find((p) => p.replace(/\D/g, "").length >= 10 && p.replace(/\D/g, "").length <= 13) ?? "";

  // Name: one of the first lines, 2-4 words of letters only.
  const nameLine =
    lines
      .slice(0, 8)
      .map((l) => l.split(/[|•·,]/)[0].trim())
      .find((l) => /^[A-Za-z][A-Za-z.'-]*(?: [A-Za-z][A-Za-z.'-]*){1,3}$/.test(l) && !ROLE_WORDS.test(l) && !/resume|curriculum|vitae/i.test(l)) ??
    "";
  const full_name = nameLine
    .split(" ")
    .map((w) => (w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w))
    .join(" ");

  // Headline: a short line near the top that reads like a job title.
  const headline = (
    lines
      .slice(0, 10)
      .find((l) => l !== nameLine && l.length <= 80 && ROLE_WORDS.test(l) && !l.includes("@") && !/\d{5,}/.test(l)) ?? ""
  )
    .split(/\s[|•·]\s/)[0]
    .trim();

  const top = lines.slice(0, 15).join(" ");
  const location = CITIES.find((c) => new RegExp(`\\b${escapeRe(c)}\\b`, "i").test(top)) ?? "";

  const skills = findSkills(text);
  return {
    full_name,
    email,
    phone,
    headline,
    summary: "",
    location,
    total_experience_years: findYears(withoutEducation(lines)),
    skills,
    suggested_roles: suggestRoles(skills, headline),
    experience: [],
    education: [],
  };
}
