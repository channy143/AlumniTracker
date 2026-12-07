export const PESO_FB_PAGE_URL = 'https://www.facebook.com/profile.php?id=100085444406442';
export const PESO_FB_PLUGIN_URL =
  'https://www.facebook.com/plugins/page.php?href=https%3A%2F%2Fwww.facebook.com%2Fprofile.php%3Fid%3D100085444406442&tabs=timeline%2Cevents&width=500&height=1500';

export interface PesoJobPosting {
  id: string;
  employer_id: string | null;
  company_name: string;
  position: string;
  description: string;
  description_preview?: string;
  requirements: string[];
  requirements_preview?: string;
  location: string;
  job_type: string;
  salary_range: string;
  is_alumni_exclusive: boolean;
  required_skills: string[];
  experience_level: string;
  is_remote: boolean;
  industry: string;
  created_at: string;
  expires_at: string | null;
  application_url: string;
  poster_url: string;
  gallery_images: string[];
  vacancies_count: number;
  contact_phone: string | null;
  contact_email: string | null;
  company_website: string;
  company_email: string | null;
  company_logo: string | null;
  company_industry: string;
  poster_avatar_url: string | null;
  poster_name: string;
  fb_url: string;
}

// Permanent, reliable fallback imagery for PESO - City of Naga, Cebu posts
// (Facebook CDN scontent.*.fbcdn.net URLs carry short-lived `oe` signatures that expire with HTTP 403)
export const PESO_FALLBACK_IMAGES = {
  jobFair: [
    'https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=1200&q=85',
    'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=1200&q=85',
    'https://images.unsplash.com/photo-1497366216548-37526070297c?w=1200&q=85',
    'https://images.unsplash.com/photo-1511632765486-a01980e01a18?w=1200&q=85',
  ],
  jobFairComingSoon: [
    'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=1200&q=85',
  ],
  minebeaMitsumi: [
    '/image/minebeamitsumi-peso-naga-2.jpg',
    'https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?w=1200&q=85',
  ],
  smawTraining: [
    'https://images.unsplash.com/photo-1504917595217-d4dc5ebe6122?w=1200&q=85',
  ],
  ipi: [
    'https://images.unsplash.com/photo-1581092160607-ee22621dd758?w=1200&q=85',
    'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?w=1200&q=85',
  ],
  oasiaGlobal: [
    'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?w=1200&q=85',
  ],
  default: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=1200&q=85',
} as const;

/**
 * Checks whether a URL points to Facebook's signed CDN (fbcdn.net / fbsbx.com).
 */
export function isFacebookCdnUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return /(?:^|\.)fbcdn\.net$|(?:^|\.)fbsbx\.com$/i.test(parsed.hostname);
  } catch {
    return /fbcdn\.net|fbsbx\.com/i.test(url);
  }
}

/**
 * Detects Facebook CDN URLs whose signed `oe` (hex Unix expiration) has passed
 * or whose `oh` signature hash is missing/truncated (which Facebook rejects with HTTP 403).
 */
export function isExpiredOrInvalidFbCdnUrl(url?: string | null): boolean {
  if (!isFacebookCdnUrl(url)) return false;
  try {
    const parsed = new URL(url!);
    const oe = parsed.searchParams.get('oe');
    const oh = parsed.searchParams.get('oh');

    // Truncated or missing signature hash always 403s on Facebook CDN
    if (!oh || oh.length < 24) return true;

    // Missing or expired hex Unix timestamp (`oe`) always 403s on Facebook CDN
    if (!oe || !/^[0-9a-f]+$/i.test(oe)) return true;
    const expiryMs = parseInt(oe, 16) * 1000;
    if (!Number.isFinite(expiryMs) || expiryMs <= Date.now() + 60 * 1000) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Sanitizes a single image URL, replacing expired/invalid Facebook CDN URLs with a safe fallback.
 */
export function sanitizePesoImageUrl(url?: string | null, fallback: string | null = null): string | null {
  if (!url || typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  if (isExpiredOrInvalidFbCdnUrl(trimmed)) return fallback;
  return trimmed;
}

/**
 * Sanitizes an array of image URLs, filtering out expired/invalid Facebook CDN URLs
 * and falling back to reliable imagery if none remain.
 */
export function sanitizePesoImageList(urls?: string[] | null, fallbackUrls: readonly string[] = []): string[] {
  const valid = (Array.isArray(urls) ? urls : [])
    .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    .filter((u) => !isExpiredOrInvalidFbCdnUrl(u));
  if (valid.length > 0) return Array.from(new Set(valid));
  return Array.from(fallbackUrls);
}

// Curated Baseline Posts from PESO - City of Naga, Cebu Facebook Timeline
export const BASELINE_PESO_POSTS: PesoJobPosting[] = [
  {
    id: 'peso-fb-post-1795603873',
    employer_id: null,
    position: 'City of Naga Year-End Job Fair 2026 (Brgy. Colon Gymnasium)',
    company_name: 'PESO - City of Naga, Cebu · Official Upcoming Event',
    description: `CITY OF NAGA YEAR-END JOB FAIR ALERT!

Still looking for the perfect job? Ready for a fresh start? Don't miss your chance to land your dream job before the year ends!

The City Government of Naga, through the Public Employment Service Office (PESO), invites you to the City of Naga Year-End Job Fair!

🗓 Date: November 27, 2026 (Friday)
⏰ Time: 9:00 A.M. - 4:00 P.M.
📍 Venue: Brgy. Colon Gymnasium, City of Naga, Cebu 

Whether you're a fresh graduate or an experienced professional, exciting career opportunities are waiting for you!

Bring as many resumes as you can, dress to impress, and get ready for a chance to be HIRED-ON-THE-SPOT!

Don't just end the year—welcome it with a new beginning!

See you at the job fair, Nagahanons!`,
    description_preview:
      'CITY OF NAGA YEAR-END JOB FAIR ALERT! Date: November 27, 2026 (Friday) 9:00 AM - 4:00 PM at Brgy. Colon Gymnasium, City of Naga, Cebu. Bring multiple resumes and get ready to be hired on-the-spot!',
    requirements: [
      'Date & Time: Friday, November 27, 2026 (9:00 A.M. – 4:00 P.M.)',
      'Venue: Brgy. Colon Gymnasium, City of Naga, Cebu',
      'Bring multiple copies of updated resume / biodata with 2x2 ID photos',
      'Valid government ID, school ID, or CTU-Naga alumni ID',
      'Wear smart casual or business attire for on-the-spot employer interviews',
      'Open to all Nagahanons, CTU-Naga graduates, and job seekers',
    ],
    requirements_preview:
      'Nov 27, 2026 (Friday) 9AM–4PM at Brgy. Colon Gymnasium. Bring updated resumes and valid ID. Hired on-the-spot interviews with participating employers.',
    industry: 'Multi-Industry Mega Job Fair Event',
    required_skills: ['Hired On-The-Spot', 'Local & Overseas Jobs', 'Fresh Graduates Welcome', 'PESO Naga Event'],
    location: 'Brgy. Colon Gymnasium, City of Naga, Cebu',
    job_type: 'Job Fair Event',
    is_remote: false,
    is_alumni_exclusive: false,
    salary_range: 'Nov 27 · 9AM–4PM',
    experience_level: 'Open to All Graduates',
    created_at: '2026-11-25T10:51:13Z',
    expires_at: null,
    vacancies_count: 1000,
    application_url: PESO_FB_PAGE_URL,
    fb_url: PESO_FB_PAGE_URL,
    poster_url: PESO_FALLBACK_IMAGES.jobFair[0],
    gallery_images: [...PESO_FALLBACK_IMAGES.jobFair],
    contact_phone: null,
    contact_email: null,
    company_website: PESO_FB_PAGE_URL,
    company_email: null,
    company_logo: null,
    company_industry: 'Public Employment Service',
    poster_avatar_url: null,
    poster_name: 'PESO - City of Naga, Cebu',
  },
  {
    id: 'peso-fb-post-1795494755',
    employer_id: null,
    position: 'City of Naga Year-End Job Fair (Coming Soon Advisory)',
    company_name: 'PESO - City of Naga, Cebu · Job Fair Advisory',
    description: `Thousands of jobs. One massive event.

End the year by taking one step closer to landing your dream job!

Prepare your resumes, practice your pitch, and get ready to be hired on the spot— the City of Naga Year-End Job Fair is COMING SOON!

Stay tuned for the complete details, Nagahanons!`,
    description_preview:
      'Thousands of jobs. One massive event. End the year by taking one step closer to landing your dream job! Prepare your resumes, practice your pitch, and get ready to be hired on the spot— the City of Naga Year-End Job Fair is COMING SOON!',
    requirements: [
      'Event: City of Naga Year-End Local & Overseas Job Fair (Coming Soon)',
      'Venue & Participating Employers: Stay tuned for official announcement by PESO Naga',
      'Prepare multiple copies of updated resume / biodata with 2x2 ID photos',
      'Open to all Nagahanons, CTU-Naga graduates, and job seekers',
    ],
    requirements_preview:
      'City of Naga Year-End Job Fair COMING SOON! Prepare your resumes and stay tuned for complete event details from PESO - City of Naga, Cebu.',
    industry: 'Mega Job Fair Advisory',
    required_skills: ['Coming Soon', 'Local & Overseas Jobs', 'Career Event', 'PESO Naga Advisory'],
    location: 'City of Naga, Cebu',
    job_type: 'Job Fair Event',
    is_remote: false,
    is_alumni_exclusive: false,
    salary_range: 'Coming Soon · Naga, Cebu',
    experience_level: 'Open to All',
    created_at: '2026-11-24T04:32:35Z',
    expires_at: null,
    vacancies_count: 1000,
    application_url: PESO_FB_PAGE_URL,
    fb_url: PESO_FB_PAGE_URL,
    poster_url: PESO_FALLBACK_IMAGES.jobFairComingSoon[0],
    gallery_images: [...PESO_FALLBACK_IMAGES.jobFairComingSoon],
    contact_phone: null,
    contact_email: null,
    company_website: PESO_FB_PAGE_URL,
    company_email: null,
    company_logo: null,
    company_industry: 'Public Employment Service',
    poster_avatar_url: null,
    poster_name: 'PESO - City of Naga, Cebu',
  },
  {
    id: 'peso-fb-post-1795135195',
    employer_id: null,
    position: 'MinebeaMitsumi Career Opportunities (On-Site Hiring)',
    company_name: 'MinebeaMitsumi · PESO - City of Naga, Cebu',
    description: `EYES HERE, JOB SEEKERS!

MinebeaMitsumi is back with exciting career opportunities — open to all dedicated and qualified Nagahanons! Whether you're starting your career or seeking new challenges, this could be the opportunity you've been waiting for.

📅 Schedule: November 7 & 21, 2026 (Saturday)
⏰ Time: 9:00 A.M. - 4:00 P.M.
📍 Venue: VAL Hall, Ground Floor, City Hall Bldg., City of Naga, Cebu

Open Positions for Danao & Naga Factory:
• Equipment Technicians (40)
• Sr. Equipment Technician (10)
• Process Engineers (15)
• Quality Engineers (10)
• Quality Assurance Engineers (10)
• Finance Staff (5)
• Equipment Engineers (10)
• Sr. Equipment Engineers (5)
• Office Associate (10)
• Production Staff (20)
• Machinist (10)
• Material Planner (5)

Just bring your resume, wear smart casual attire, and seize the chance to get hired on-the-spot!`,
    description_preview:
      'EYES HERE, JOB SEEKERS! MinebeaMitsumi is back with exciting career opportunities—open to all dedicated and qualified Nagahanons! Date: November 7 & 21, 2026 (Saturday, 9:00 A.M. - 4:00 P.M.) at VAL Hall, Ground Floor, City Hall Bldg., Naga, Cebu. Just bring your resume, wear smart casual attire, and seize the chance to get hired on-the-spot!',
    requirements: [
      'Bring multiple copies of updated resume with 2x2 ID picture',
      'Wear smart casual or business casual attire',
      'Engineering, Technology, Industrial, or Vocational degree/background for technical roles',
      'College graduates or level for admin, office associate, and finance roles',
      'Fresh graduates and experienced professionals are welcome to apply',
    ],
    requirements_preview:
      'Walk-in with your updated resume in smart casual attire at VAL Hall, Ground Floor, City Hall Bldg., City of Naga, Cebu (9:00 A.M. – 4:00 P.M.).',
    industry: 'Manufacturing, Engineering & Electronics',
    required_skills: ['Engineering & Technical', 'Production & QA', 'Hired On-The-Spot', 'VAL Hall City of Naga'],
    location: 'VAL Hall, Ground Floor, City Hall Bldg., Naga, Cebu',
    job_type: 'full-time',
    is_remote: false,
    is_alumni_exclusive: false,
    salary_range: 'Nov 7 & 21 · 9AM–4PM',
    experience_level: 'Open to Graduates',
    created_at: '2026-11-20T00:39:55Z',
    expires_at: null,
    vacancies_count: 150,
    application_url: PESO_FB_PAGE_URL,
    fb_url: PESO_FB_PAGE_URL,
    poster_url: PESO_FALLBACK_IMAGES.minebeaMitsumi[0],
    gallery_images: [...PESO_FALLBACK_IMAGES.minebeaMitsumi],
    contact_phone: null,
    contact_email: null,
    company_website: PESO_FB_PAGE_URL,
    company_email: null,
    company_logo: null,
    company_industry: 'Manufacturing & Precision Engineering',
    poster_avatar_url: null,
    poster_name: 'MinebeaMitsumi · PESO City of Naga',
  },
  {
    id: 'peso-fb-post-1794992031',
    employer_id: null,
    position: 'Sugbo Kahanas Free SMAW Training (Shielded Metal Arc Welding)',
    company_name: 'City Government of Naga & PESO Naga · Sugbo Kahanas',
    description: `FREE SMAW TRAINING – NOW OPEN FOR REGISTRATION!

Ready to develop your welding skills and gain valuable technical knowledge? This is your chance!

The City Government of Naga, in partnership with the Office of Vice Governor Glenn Soco through the Sugbu Kahanas Skills Training Program, is now accepting 20 qualified trainees!

PROGRAM DETAILS:
• Course: Shielded Metal Arc Welding (SMAW)
• Available Slots: 20 (First-come, first-served basis)
• Duration: 34 Days
• Venue: City of Naga, Cebu

SCHOLAR BENEFITS:
• Daily Training Allowance
• ₱7,000 Financial Assistance for processing employment requirements upon training completion

HOW TO APPLY:
Visit the PESO - City of Naga, Cebu office to submit requirements and secure your slot.
Deadline of application: Thursday, November 19, 2026. Limited to first 20 qualified applicants!`,
    description_preview:
      'FREE SMAW TRAINING — The City Government of Naga in partnership with Sugbu Kahanas Skills Training Program is accepting 20 qualified trainees for Shielded Metal Arc Welding. Includes Daily Training Allowance and ₱7,000 Financial Assistance.',
    requirements: [
      'Open to all interested Nagahanons (Limited to first 20 qualified applicants)',
      'Valid Government ID or CTU-Naga Student/Alumni ID',
      'Submit required application documents directly at the PESO-Naga Office',
      'Committed to complete the 34-day technical training schedule',
    ],
    requirements_preview:
      'Limited to 20 qualified trainees. Submit requirements at PESO Naga Office. Includes daily allowance and ₱7,000 assistance.',
    industry: 'Vocational Training & Technical Skills',
    required_skills: ['Shielded Metal Arc Welding (SMAW)', 'Technical Skills', 'Sugbo Kahanas', 'PESO Naga'],
    location: 'City of Naga, Cebu (PESO Naga Office)',
    job_type: 'Technical Training',
    is_remote: false,
    is_alumni_exclusive: false,
    salary_range: '₱7,000 Allowance + Stipend',
    experience_level: 'Open to All',
    created_at: '2026-11-18T08:53:51Z',
    expires_at: null,
    vacancies_count: 20,
    application_url: PESO_FB_PAGE_URL,
    fb_url: PESO_FB_PAGE_URL,
    poster_url: PESO_FALLBACK_IMAGES.smawTraining[0],
    gallery_images: [...PESO_FALLBACK_IMAGES.smawTraining],
    contact_phone: null,
    contact_email: null,
    company_website: PESO_FB_PAGE_URL,
    company_email: null,
    company_logo: null,
    company_industry: 'Technical Education & Skills Training',
    poster_avatar_url: null,
    poster_name: 'Sugbo Kahanas & PESO Naga',
  },
  {
    id: 'peso-fb-post-1794982959',
    employer_id: null,
    position: 'International Pharmaceuticals Inc. (IPI) — Cebu Vacancies',
    company_name: 'International Pharmaceuticals Inc. (IPI) · PESO Naga',
    description: `JOB HIRING ALERT!

Still searching for the perfect job opportunity? Your next big break might be just around the corner!

International Pharmaceuticals Inc. (IPI) is opening its doors to passionate, talented, and dedicated individuals to become part of its growing team in Cebu!

Explore the available vacancies and send your resume directly to hrdrecruit@ipi.ph to submit your application.

Be part of something bigger. Build your future with IPI! Apply now, Nagahanons!`,
    description_preview:
      'JOB HIRING ALERT! International Pharmaceuticals Inc. (IPI) is opening its doors to passionate, talented, and dedicated individuals to become part of its growing team in Cebu! Explore available vacancies and send your resume to hrdrecruit@ipi.ph.',
    requirements: [
      'Send updated resume directly to hrdrecruit@ipi.ph',
      'Subject line: Application - [Position Name] - [Your Full Name]',
      'Open positions across Corporate, Administrative, Manufacturing, QA, and Sales',
      'Coordinate with PESO - City of Naga, Cebu for employer referral assistance',
    ],
    requirements_preview:
      'Send your updated resume directly to hrdrecruit@ipi.ph or coordinate with PESO - City of Naga, Cebu.',
    industry: 'Pharmaceutical, Corporate & Manufacturing',
    required_skills: ['Corporate & Admin', 'Manufacturing & QA', 'Sales & Operations', 'hrdrecruit@ipi.ph'],
    location: 'Cebu / City of Naga (Apply via hrdrecruit@ipi.ph)',
    job_type: 'full-time',
    is_remote: false,
    is_alumni_exclusive: false,
    salary_range: 'hrdrecruit@ipi.ph',
    experience_level: 'Open to Graduates',
    created_at: '2026-11-18T06:22:39Z',
    expires_at: null,
    vacancies_count: 15,
    application_url: 'mailto:hrdrecruit@ipi.ph',
    fb_url: PESO_FB_PAGE_URL,
    poster_url: PESO_FALLBACK_IMAGES.ipi[0],
    gallery_images: [...PESO_FALLBACK_IMAGES.ipi],
    contact_phone: null,
    contact_email: 'hrdrecruit@ipi.ph',
    company_website: 'https://ipi.ph',
    company_email: 'hrdrecruit@ipi.ph',
    company_logo: null,
    company_industry: 'Pharmaceutical Manufacturing',
    poster_avatar_url: null,
    poster_name: 'IPI HR Recruitment',
  },
  {
    id: 'peso-fb-post-1794556131',
    employer_id: null,
    position: 'Oasia Global Resources Inc. Special Recruitment Activity',
    company_name: 'Oasia Global Resources Inc. · PESO Naga',
    description: `ATTENTION, NAGAHANONS!

OASIA GLOBAL RESOURCES INC. will conduct a Special Recruitment Activity here in Naga. If you are at least 24-43 years old, high school, college level or graduate, first timer or not, as long as you're willing to work as a Domestic Helper abroad, this is for you! 

Salary offer is 400 US Dollars per month w/ no placement fee and no salary deduction. 

Should you be interested to apply, just bring your biodata or resume and visit on the scheduled date and venue:
📅 Date: November 16, 2026
⏰ Time: 9:00 A.M. - 4:00 P.M.
📍 Venue: Inayagan Barangay Hall, City of Naga, Cebu

For more details, visit PESO City of Naga or attend the recruitment activity!`,
    description_preview:
      'ATTENTION, NAGAHANONS! OASIA GLOBAL RESOURCES INC. will conduct a Special Recruitment Activity in Inayagan Barangay Hall, Naga. 400 USD/month, no placement fee, no salary deduction.',
    requirements: [
      'At least 24–43 years old',
      'High school, college level, or college graduate (first-timers or experienced)',
      'Bring updated biodata or resume with recent photos',
      'No placement fee and no salary deduction',
      'Visit Inayagan Barangay Hall, City of Naga on scheduled activity date',
    ],
    requirements_preview:
      'At least 24-43 years old. High school or college level/graduate. 400 USD/month with no placement fee.',
    industry: 'Overseas Employment & Recruitment Activity',
    required_skills: ['Overseas Employment', 'Special Recruitment Activity', 'No Placement Fee', 'Inayagan Barangay Hall'],
    location: 'Inayagan Barangay Hall, City of Naga, Cebu',
    job_type: 'Special Recruitment Activity',
    is_remote: false,
    is_alumni_exclusive: false,
    salary_range: '$400 USD / month',
    experience_level: 'Open to All',
    created_at: '2026-11-13T07:48:51Z',
    expires_at: null,
    vacancies_count: 50,
    application_url: PESO_FB_PAGE_URL,
    fb_url: PESO_FB_PAGE_URL,
    poster_url: PESO_FALLBACK_IMAGES.oasiaGlobal[0],
    gallery_images: [...PESO_FALLBACK_IMAGES.oasiaGlobal],
    contact_phone: null,
    contact_email: null,
    company_website: PESO_FB_PAGE_URL,
    company_email: null,
    company_logo: null,
    company_industry: 'International Employment Agency',
    poster_avatar_url: null,
    poster_name: 'Oasia Global Resources',
  },
];

// Normalize Facebook Mathematical Bold/Italic Unicode characters (e.g. 𝐂𝐢𝐭𝐲 -> City)
export function normalizeFbUnicodeText(input: string): string {
  if (!input) return '';
  let out = '';
  for (const ch of input) {
    const cp = ch.codePointAt(0) || 0;
    if (cp >= 0x1d400 && cp <= 0x1d419) out += String.fromCharCode(65 + (cp - 0x1d400));
    else if (cp >= 0x1d41a && cp <= 0x1d433) out += String.fromCharCode(97 + (cp - 0x1d41a));
    else if (cp >= 0x1d5d4 && cp <= 0x1d5ed) out += String.fromCharCode(65 + (cp - 0x1d5d4));
    else if (cp >= 0x1d5ee && cp <= 0x1d607) out += String.fromCharCode(97 + (cp - 0x1d5ee));
    else if (cp >= 0x1d5a0 && cp <= 0x1d5b9) out += String.fromCharCode(65 + (cp - 0x1d5a0));
    else if (cp >= 0x1d5ba && cp <= 0x1d5d3) out += String.fromCharCode(97 + (cp - 0x1d5ba));
    else if (cp >= 0x1d7ce && cp <= 0x1d7d7) out += String.fromCharCode(48 + (cp - 0x1d7ce));
    else if (cp >= 0x1d7ec && cp <= 0x1d7f5) out += String.fromCharCode(48 + (cp - 0x1d7ec));
    else out += ch;
  }
  return out;
}

export function extractPostGalleryImages(post: any): string[] {
  let raw: string[] = [];
  if (Array.isArray(post?.albumPhotoURLs) && post.albumPhotoURLs.length > 0) {
    raw = post.albumPhotoURLs.filter(Boolean);
  } else if (post?.photoURL) {
    raw = [post.photoURL];
  } else if (Array.isArray(post?.attachedStory?.albumPhotoURLs) && post.attachedStory.albumPhotoURLs.length > 0) {
    raw = post.attachedStory.albumPhotoURLs.filter(Boolean);
  } else if (post?.attachedStory?.photoURL) {
    raw = [post.attachedStory.photoURL];
  }
  return raw.filter((u) => typeof u === 'string' && u.trim().length > 0 && !isExpiredOrInvalidFbCdnUrl(u));
}

export function buildDynamicPesoJobFromPost(post: any, idx: number): PesoJobPosting | null {
  const rawMain = String(post?.message || '');
  const rawAttached = String(post?.attachedStory?.message || '');
  const normMain = normalizeFbUnicodeText(rawMain).trim();
  const normAttached = normalizeFbUnicodeText(rawAttached).trim();
  const combined = `${normMain}\n${normAttached}`.trim();
  if (!combined) return null;

  const images = extractPostGalleryImages(post);
  const createdIso = post.createdTime ? new Date(post.createdTime * 1000).toISOString() : new Date().toISOString();
  const postId = `peso-fb-post-${post?.createdTime || idx}`;

  // 1a. City of Naga Year-End Job Fair — Coming Soon Advisory (Single Image)
  if (/coming soon/i.test(combined) && /year-end|yearend|job fair/i.test(combined)) {
    const singleImage = images.length > 0 ? [images[0]] : BASELINE_PESO_POSTS[1].gallery_images;
    return {
      ...BASELINE_PESO_POSTS[1],
      id: postId,
      description: combined,
      description_preview: combined.slice(0, 320).replace(/\s+/g, ' ').trim(),
      created_at: createdIso,
      poster_url: singleImage[0],
      gallery_images: singleImage,
    };
  }

  // 1b. City of Naga Year-End Job Fair — Official Event Alert (Multiple Images / Album)
  if (/City of Naga Year-End Job Fair|Year-End Job Fair/i.test(combined)) {
    const exactImages = images.length > 0 ? images : BASELINE_PESO_POSTS[0].gallery_images;
    const venueMatch = combined.match(/(?:Venue\s*:|📍\s*(?:Venue\s*:)?)\s*([^\n\r]+)/i);
    const dateMatch = combined.match(/(?:Date\s*:|🗓\s*(?:Date\s*:)?)\s*([^\n\r]+)/i);
    const venue = venueMatch ? venueMatch[1].trim() : 'Brgy. Colon Gymnasium, City of Naga, Cebu';
    const salaryRange = dateMatch ? `${dateMatch[1].trim().slice(0, 15)} · 9AM–4PM` : 'Nov 27 · 9AM–4PM';

    return {
      ...BASELINE_PESO_POSTS[0],
      id: postId,
      location: venue,
      salary_range: salaryRange,
      description: combined,
      description_preview: combined.slice(0, 320).replace(/\s+/g, ' ').trim(),
      created_at: createdIso,
      poster_url: exactImages[0],
      gallery_images: exactImages,
    };
  }

  // 2. MinebeaMitsumi On-Site Hiring (with accurate flyer)
  if (/MinebeaMitsumi/i.test(combined)) {
    const exactGallery =
      images.length >= 2
        ? images
        : images.length === 1
          ? Array.from(new Set([images[0], '/image/minebeamitsumi-peso-naga-2.jpg']))
          : [...BASELINE_PESO_POSTS[2].gallery_images];
    return {
      ...BASELINE_PESO_POSTS[2],
      id: postId,
      created_at: createdIso,
      poster_url: exactGallery[0],
      gallery_images: exactGallery,
    };
  }

  // 3. Free SMAW Training (Welding)
  if (/SMAW TRAINING|Shielded Metal Arc Welding|Sugbo Kahanas/i.test(combined)) {
    const exactGallery = images.length > 0 ? images : BASELINE_PESO_POSTS[3].gallery_images;
    return {
      ...BASELINE_PESO_POSTS[3],
      id: postId,
      created_at: createdIso,
      poster_url: exactGallery[0],
      gallery_images: exactGallery,
    };
  }

  // 4. International Pharmaceuticals Inc. (IPI)
  if (/International Pharmaceuticals|\(IPI\)|hrdrecruit@ipi\.ph/i.test(combined)) {
    const exactGallery = images.length > 0 ? images : BASELINE_PESO_POSTS[4].gallery_images;
    return {
      ...BASELINE_PESO_POSTS[4],
      id: postId,
      created_at: createdIso,
      poster_url: exactGallery[0],
      gallery_images: exactGallery,
    };
  }

  // 5. OASIA Global Resources Inc.
  if (/OASIA GLOBAL RESOURCES|Oasia Global/i.test(combined)) {
    const exactGallery = images.length > 0 ? images : BASELINE_PESO_POSTS[5].gallery_images;
    return {
      ...BASELINE_PESO_POSTS[5],
      id: postId,
      created_at: createdIso,
      poster_url: exactGallery[0],
      gallery_images: exactGallery,
    };
  }

  // 6. Any Other / Brand-New Post from PESO - City of Naga, Cebu Facebook Timeline:
  const sourceText = normMain.length > 40 ? normMain : normAttached || normMain;
  const lines = sourceText
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s•▪►▶✅🔥✨💼🚀🙌📢⚠️📍📅⏰📩]+/, '').trim())
    .filter(Boolean);

  const firstLine = lines[0] || 'PESO City of Naga Career & Hiring Advisory';
  let title = firstLine;
  if (/^(JOB HIRING ALERT|EYES HERE|ATTENTION|CALLING ALL|LOOK|ANNOUNCEMENT)/i.test(firstLine) && lines[1]) {
    title = lines[1].length <= 85 ? lines[1] : `${firstLine.replace(/!+$/, '')} — ${lines[1].slice(0, 65)}`;
  }
  if (title.length > 85) {
    title = `${title.slice(0, 82).trim()}...`;
  }

  const locMatch = combined.match(/(?:📍|Venue\s*:)\s*([^\n\r]+)/i);
  const location = locMatch ? locMatch[1].trim() : 'City of Naga, Cebu';

  const emailMatch = combined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const dateMatch = combined.match(/(?:📅|Date\s*:|Deadline[^:\n]*:)\s*([^\n\r]+)/i);
  const salaryMatch = combined.match(/(?:₱|\$|PHP|USD)\s?[0-9,]+(?:\s*(?:per month|\/month|Allowance))?/i);
  const salaryRange =
    (salaryMatch && salaryMatch[0].trim()) ||
    (dateMatch && dateMatch[1].trim().slice(0, 28)) ||
    (emailMatch && emailMatch[0].trim()) ||
    'PESO Naga Advisory';

  const isEvent = /job fair|special recruitment|sra|event|training/i.test(combined);
  const actorName = post?.attachedStory?.actorName || 'PESO - City of Naga, Cebu';
  const fallbackPoster = BASELINE_PESO_POSTS[0].poster_url;
  const exactGallery = images.length > 0 ? images : [fallbackPoster];

  return {
    id: postId,
    employer_id: null,
    position: title,
    company_name: actorName.includes('PESO') ? `${actorName} · Official Post` : `${actorName} · PESO Naga`,
    description: combined,
    description_preview: sourceText.replace(/\s+/g, ' ').trim(),
    requirements: [
      `Official posting from PESO - City of Naga, Cebu (${location}).`,
      'Bring updated copies of resume / biodata with recent ID pictures.',
      'Open to qualified Nagahanons and CTU-Naga alumni applicants.',
      'Check official PESO Facebook page for additional announcements.',
    ],
    requirements_preview: `Official posting from PESO - City of Naga, Cebu. Visit ${location} or check the official PESO Facebook page for complete application requirements.`,
    industry: isEvent ? 'PESO Recruitment & Career Event' : 'PESO Partner Employer / Program',
    required_skills: ['PESO City of Naga', 'Official FB Posting'],
    location,
    job_type: isEvent ? 'Job Fair Event' : 'full-time',
    is_remote: false,
    is_alumni_exclusive: false,
    salary_range: salaryRange,
    experience_level: 'Open to Qualified Applicants',
    created_at: createdIso,
    expires_at: null,
    vacancies_count: 20,
    application_url: emailMatch ? `mailto:${emailMatch[0]}` : PESO_FB_PAGE_URL,
    fb_url: PESO_FB_PAGE_URL,
    poster_url: exactGallery[0],
    gallery_images: exactGallery,
    contact_phone: null,
    contact_email: emailMatch ? emailMatch[0] : null,
    company_website: PESO_FB_PAGE_URL,
    company_email: emailMatch ? emailMatch[0] : null,
    company_logo: null,
    company_industry: 'Public Employment Service',
    poster_avatar_url: null,
    poster_name: actorName,
  };
}

export function deduplicateJobs(jobs: PesoJobPosting[]): PesoJobPosting[] {
  const seenIds = new Set<string>();
  const result: PesoJobPosting[] = [];

  for (const job of jobs) {
    if (!job) continue;
    const idKey = String(job.id || '').trim();
    if (!idKey || seenIds.has(idKey)) {
      continue;
    }
    seenIds.add(idKey);
    result.push(job);
  }

  return result;
}

let cachedAllPesoJobs: PesoJobPosting[] | null = null;
let lastAllFetchTime = 0;
const PESO_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Verifies live Facebook CDN image URLs with a quick HEAD probe so any URL
 * rejected by Facebook (e.g. HTTP 403) is replaced server-side before reaching clients.
 */
async function probeFbImageReachable(url: string): Promise<boolean> {
  if (!isFacebookCdnUrl(url)) return true;
  if (isExpiredOrInvalidFbCdnUrl(url)) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

async function sanitizeLivePostImages(posts: PesoJobPosting[]): Promise<PesoJobPosting[]> {
  const uniqueFbUrls = new Set<string>();
  posts.forEach((p) => {
    if (isFacebookCdnUrl(p.poster_url)) uniqueFbUrls.add(p.poster_url);
    (p.gallery_images || []).forEach((u) => {
      if (isFacebookCdnUrl(u)) uniqueFbUrls.add(u);
    });
  });

  if (uniqueFbUrls.size === 0) return posts;

  const reachabilityEntries = await Promise.all(
    Array.from(uniqueFbUrls).map(async (url) => [url, await probeFbImageReachable(url)] as const)
  );
  const reachableMap = new Map<string, boolean>(reachabilityEntries);

  const baselineById = new Map(BASELINE_PESO_POSTS.map((b) => [b.id, b]));

  return posts.map((post) => {
    const baseline = baselineById.get(post.id);
    const fallbackGallery = baseline ? baseline.gallery_images : [PESO_FALLBACK_IMAGES.default];

    const validGallery = (post.gallery_images || []).filter(
      (u) => !isFacebookCdnUrl(u) || reachableMap.get(u) === true
    );
    const finalGallery = validGallery.length > 0 ? validGallery : [...fallbackGallery];

    const posterOk = post.poster_url && (!isFacebookCdnUrl(post.poster_url) || reachableMap.get(post.poster_url) === true);
    const finalPoster = posterOk ? post.poster_url : finalGallery[0];

    return {
      ...post,
      poster_url: finalPoster,
      gallery_images: finalGallery,
    };
  });
}

/**
 * Returns ALL posts fetched from the PESO - City of Naga, Cebu Facebook page.
 * Chronologically sorted descending by created_at (the 1st item is always the latest post).
 * Preserves distinct posts while preventing duplicate keys.
 */
export async function getAllPesoFacebookJobs(): Promise<PesoJobPosting[]> {
  const now = Date.now();
  if (cachedAllPesoJobs && now - lastAllFetchTime < PESO_CACHE_TTL_MS) {
    return cachedAllPesoJobs;
  }

  try {
    const res = await fetch(PESO_FB_PLUGIN_URL, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    const html = await res.text();
    const m = html.match(/"timelinePosts":(\[[\s\S]*?\])\s*,\s*"pluginHeight"/);
    if (m) {
      const posts = JSON.parse(m[1]);
      if (Array.isArray(posts) && posts.length > 0) {
        // Sort newest first
        posts.sort((a: any, b: any) => Number(b.createdTime || 0) - Number(a.createdTime || 0));

        const mapped = posts
          .map((p: any, i: number) => buildDynamicPesoJobFromPost(p, i))
          .filter((item): item is PesoJobPosting => Boolean(item));

        if (mapped.length > 0) {
          // Combine live posts with baselines and deduplicate by post ID
          const combined = deduplicateJobs([...mapped, ...BASELINE_PESO_POSTS]);
          combined.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

          const verified = await sanitizeLivePostImages(combined);
          cachedAllPesoJobs = verified;
          lastAllFetchTime = now;
          return verified;
        }
      }
    }
  } catch {
    // If external fetch fails, fallback to baseline curated posts
  }

  const fallback = deduplicateJobs(BASELINE_PESO_POSTS).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  cachedAllPesoJobs = fallback;
  lastAllFetchTime = now;
  return fallback;
}

/**
 * Returns top 3 featured posts for the hero / landing page spotlight
 */
export async function getFeaturedPesoFacebookJobs(): Promise<PesoJobPosting[]> {
  const all = await getAllPesoFacebookJobs();
  // Exclude technical skills training from the 3 featured slots if enough hiring postings exist
  const employerJobs = all.filter((j) => !/smaw|welding/i.test(j.position));
  const featured = employerJobs.length >= 3 ? employerJobs.slice(0, 3) : all.slice(0, 3);
  return featured;
}

/**
 * Find single job by ID
 */
export async function getPesoJobById(id: string): Promise<PesoJobPosting | null> {
  const all = await getAllPesoFacebookJobs();
  return all.find((j) => String(j.id) === String(id)) || null;
}

/**
 * Differentiates whether a PESO Facebook post is a genuine employer job vacancy
 * versus a general announcement or event advisory (e.g. Job Fair alert, coming soon teaser, training program).
 */
export function isPesoJobPosting(post: PesoJobPosting): boolean {
  if (!post) return false;
  const title = (post.position || '').toLowerCase();
  const type = (post.job_type || '').toLowerCase();
  const industry = (post.industry || '').toLowerCase();

  // If explicitly labeled as Job Fair Event, Announcement, Advisory, or Technical Training
  if (type === 'job fair event' || type === 'announcement' || type === 'advisory' || type === 'technical training') {
    return false;
  }
  if (/year-end job fair|yearend job fair|job fair alert|coming soon advisory|free smaw training/i.test(title)) {
    return false;
  }
  if (/multi-industry mega job fair|skills training|recruitment advisory/i.test(industry)) {
    return false;
  }

  // True employer hiring opportunities (e.g. MinebeaMitsumi, IPI, Oasia Global)
  return true;
}

export function isPesoEventOrAnnouncement(post: PesoJobPosting): boolean {
  return !isPesoJobPosting(post);
}

/**
 * Returns only genuine PESO employer job vacancies for the Job Postings page
 */
export async function getPesoHiringJobsOnly(): Promise<PesoJobPosting[]> {
  const all = await getAllPesoFacebookJobs();
  return all.filter((j) => isPesoJobPosting(j));
}

/**
 * Returns PESO events and announcements for the Alumni Home Dashboard feed and Events/Announcements views
 */
export async function getPesoEventsAndAnnouncements(): Promise<PesoJobPosting[]> {
  const all = await getAllPesoFacebookJobs();
  return all.filter((j) => isPesoEventOrAnnouncement(j));
}
