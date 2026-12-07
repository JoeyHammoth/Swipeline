/**
 * The arXiv taxonomy as of December 2026, archive by archive. A `category`
 * filter is validated against this list, so a typo is a 400 instead of an empty
 * page; a category arXiv adds later needs a line here.
 *
 * Kept internal: `capabilities.filterValues` is where the adapter publishes it,
 * so the package surface does not grow a second list to keep in step.
 */
const TAXONOMY: ReadonlyArray<readonly [archive: string, subjects: string]> = [
  [
    'cs',
    'AI AR CC CE CG CL CR CV CY DB DC DL DM DS ET FL GL GR GT HC IR IT LG LO MA MM MS NA NE NI OH OS PF PL RO SC SD SE SF SI SY',
  ],
  ['econ', 'EM GN TH'],
  ['eess', 'AS IV SP SY'],
  [
    'math',
    'AC AG AP AT CA CO CT CV DG DS FA GM GN GR GT HO IT KT LO MG MP NA NT OA OC PR QA RA RT SG SP ST',
  ],
  ['astro-ph', 'CO EP GA HE IM SR'],
  ['cond-mat', 'dis-nn mes-hall mtrl-sci other quant-gas soft stat-mech str-el supr-con'],
  ['gr-qc', ''],
  ['hep-ex', ''],
  ['hep-lat', ''],
  ['hep-ph', ''],
  ['hep-th', ''],
  ['math-ph', ''],
  ['nlin', 'AO CD CG SI'],
  ['nucl-ex', ''],
  ['nucl-th', ''],
  [
    'physics',
    'acc-ph ao-ph app-ph atm-clus atom-ph bio-ph chem-ph class-ph comp-ph data-an ed-ph flu-dyn gen-ph geo-ph hist-ph ins-det med-ph optics opt-ph plasma pop-ph soc-ph space-ph',
  ],
  ['quant-ph', ''],
  ['q-bio', 'BM CB GN MN NC OT PE QM SC TO'],
  ['q-fin', 'CP EC GN MF PM RM ST TR'],
  ['stat', 'AP CO ME ML OT TH'],
]

export const ARXIV_CATEGORIES: readonly string[] = TAXONOMY.flatMap(([archive, subjects]) => [
  archive,
  ...subjects
    .split(' ')
    .filter(Boolean)
    .map((subject) => `${archive}.${subject}`),
])
