/**
 * The communities in the public API (/api/v1/communities), each with the
 * accounts it runs events from. One group often has several: a Facebook page, a
 * Luma calendar, an old and a new Meetup group.
 *
 * Other sites store the ids, so never change or reuse one. To add an account,
 * use its `account_id` from the database. Accounts that share an organization
 * with one listed here join by themselves (see lib/public-api.ts).
 */
export const TOPICS = [
    'Web',
    'AI and data',
    'Cloud',
    'Design',
    'Freelance',
    'Games',
    'Security',
    'Web3',
    'Campus',
] as const;

export interface Community {
    id: string;
    name: string;
    description: string | null;
    topics: (typeof TOPICS)[number][];
    /** Where people can follow the community. */
    link: string | null;
    accounts: string[];
    /** For groups with an account per campus, so a new campus joins by itself. */
    accountPrefixes?: string[];
}

export const COMMUNITIES: Community[] = [
    {
        id: 'devcon-cebu',
        name: 'DEVCON Cebu',
        description: 'The Cebu chapter of DEVCON, with talks for developers and coding hours for kids.',
        topics: ['Web', 'AI and data'],
        link: 'https://www.facebook.com/devconcebu',
        accounts: ['661589497368972', 'cal-2ocXbsNYyBphGAZ', 'cal-u9TD3AKbFGe7fld'],
    },
    {
        id: 'aws-students',
        name: 'AWS student groups',
        description: 'Cloud study jams run by students at campuses across Cebu.',
        topics: ['Cloud', 'Campus'],
        link: null,
        accounts: ['61583698383385'],
        accountPrefixes: ['aws-sbg-at-', 'aws-cloud-club-at-'],
    },
    {
        id: 'gdg-cebu',
        name: 'GDG Cebu',
        description: 'Google Developer Group, the people behind DevFest Cebu.',
        topics: ['Web', 'AI and data'],
        link: 'https://gdg.community.dev/gdg-cebu/',
        accounts: ['100064574894287', 'gdgcebuorg'],
    },
    {
        id: 'javascript-cebu',
        name: 'JavaScript Cebu',
        description: 'Volunteers sharing JavaScript and web development. They also help run Cebu Hacktoberfest.',
        topics: ['Web'],
        link: 'https://www.jscebu.org/',
        accounts: ['593043454462797', 'javascript-cebu', 'cebu-javascript-meetup'],
    },
    {
        id: 'aws-ug',
        name: 'AWS User Group Cebu',
        description: 'Cloud engineers and the cloud curious, with study days and AWS Community Day.',
        topics: ['Cloud'],
        link: 'https://www.facebook.com/awsugcebu',
        accounts: [
            '61577675367103',
            'cal-58Fivtd4JcBjF6A',
            'AWS-Usergroup-PH-Central-Visayas',
            'aws-usergroup-ph-central-visayas',
        ],
    },
    {
        id: 'wordpress-cebu',
        name: 'WordPress Cebu',
        description: 'WordPress users, new or experienced. Home of WordPress Weekend.',
        topics: ['Web', 'Freelance'],
        link: 'https://www.meetup.com/wordpresscebu/',
        accounts: ['1218205884980671', 'wordpresscebu'],
    },
    {
        id: 'owasp-cebu',
        name: 'OWASP Cebu',
        description: 'Application security: workshops and the APEX exchange.',
        topics: ['Security'],
        link: 'https://www.facebook.com/561732450361447',
        accounts: ['561732450361447'],
    },
    {
        id: 'pizzapy',
        name: 'PizzaPy',
        description: "Cebu's Python users group, with meetups, a book club and PyConf Mini.",
        topics: ['Web', 'AI and data'],
        link: 'https://pizzapy.ph/',
        accounts: ['107049890702460', 'usr-5UqijmJnhlXlnUq', 'pizzapy-ph'],
    },
    {
        id: 'data-engineering-cebu',
        name: 'Data Engineering Cebu',
        description: 'Talks on data engineering, analytics and getting data ready for AI.',
        topics: ['AI and data'],
        link: 'https://www.facebook.com/61574188777317',
        accounts: ['61574188777317', 'cal-Zdvs0Rukm8QSGCd'],
    },
    {
        id: 'cebu-digital-freelancers',
        name: 'Cebu Digital Freelancers',
        description: 'Freelancers trading skills, tools and leads.',
        topics: ['Freelance'],
        link: 'https://www.facebook.com/117360484652023',
        accounts: ['117360484652023', 'cal-pGP0USHrmQjUtwr'],
    },
    {
        id: 'ai-cebu',
        name: 'AI Cebu Community',
        description: 'Small evenings with people building AI.',
        topics: ['AI and data'],
        link: 'https://www.facebook.com/61560564626776',
        accounts: ['61560564626776', 'cal-aRvpGAFjQUoFt3f'],
    },
    {
        id: 'microsoft-cebu',
        name: 'Cebu Microsoft Tech Users Group',
        description: 'For people working with .NET and Microsoft technology.',
        topics: ['Web', 'Cloud'],
        link: 'https://www.facebook.com/61561295923335',
        accounts: ['61561295923335', 'cebumicrosofttechusersgroup'],
    },
    {
        id: 'ai-gen-cebu',
        name: 'AI Gen Cebu',
        description: 'AI Generation Cebu, on using AI in everyday work and business.',
        topics: ['AI and data'],
        link: 'https://luma.com/ai-generation-cebu',
        accounts: ['61560581234811', '283151804891522', 'cal-uFHHg14qXzgmZJV'],
    },
    {
        id: 'phpxcebu',
        name: 'PHPxCebu',
        description: 'A local meetup for PHP developers.',
        topics: ['Web'],
        link: 'https://phpxcebu.com/',
        accounts: [],
    },
    {
        id: 'cebuxd',
        name: 'CebUXD',
        description: 'User experience design: research, talks and bootcamps since 2016.',
        topics: ['Design'],
        link: 'https://www.facebook.com/CebUXD',
        accounts: ['721865187856528', 'CebUXD'],
    },
    {
        id: 'notion-cebu',
        name: 'Notion Cebu',
        description: 'People who organize work and life in Notion.',
        topics: ['Freelance'],
        link: 'https://www.facebook.com/61566184891202',
        accounts: ['61566184891202', '412631465270287', 'cal-hUJoKNUxb02Hzry', 'cal-IHDuxIG5IWeraKK', 'notion.cebu'],
    },
    {
        id: 'laravel-cebu',
        name: 'Laravel Cebu',
        description: 'PHP and Laravel developers, meeting since 2017.',
        topics: ['Web'],
        link: 'https://www.facebook.com/laravelcebu',
        accounts: ['1221595687860839'],
    },
    {
        id: 'web3-cebu',
        name: 'Web3 Cebu',
        description: 'Blockchain meetups and workshops.',
        topics: ['Web3'],
        link: 'https://www.linkedin.com/company/web3cebu',
        accounts: ['102452875984486'],
    },
    {
        id: 'cebu-game-dev',
        name: 'Cebu Game Dev',
        description: 'Game makers since 2017: game jams, playtests and workshops.',
        topics: ['Games'],
        link: 'https://www.facebook.com/CebuGameDev/',
        accounts: ['100069418982370'],
    },
    {
        id: 'react-cebu',
        name: 'React Cebu',
        description: 'Workshops and meetups for people building with React.',
        topics: ['Web'],
        link: 'https://react.jscebu.org/',
        accounts: ['285763702318843'],
    },
    {
        id: 'bisayang-cre8tives',
        name: 'Bisayang Cre8tives',
        description: 'Bisaya creatives, with mixers and film screenings.',
        topics: ['Design', 'Freelance'],
        link: 'https://www.facebook.com/151389241384956',
        accounts: ['151389241384956'],
    },
    {
        id: 'vuejs-cebu',
        name: 'Vue.js Cebu',
        description: 'For people building with Vue, from the JavaScript Cebu family.',
        topics: ['Web'],
        link: 'https://www.facebook.com/459565984464942',
        accounts: ['459565984464942'],
    },
    {
        id: 'product-practitioners',
        name: 'The Product Practitioners',
        description: 'For people who work on products.',
        topics: ['Design'],
        link: 'https://www.facebook.com/425572160645898',
        accounts: ['425572160645898'],
    },
    {
        id: 'golang-cebu',
        name: 'Golang Cebu',
        description: 'For people writing Go.',
        topics: ['Web'],
        link: 'https://www.meetup.com/golang-cebu/',
        accounts: ['golang-cebu'],
    },
    {
        id: 'r-users',
        name: 'Cebu R Users Group',
        description: 'For people using R for data and statistics.',
        topics: ['AI and data'],
        link: 'https://www.meetup.com/cebu-r-users-group-crug/',
        accounts: ['cebu-r-users-group-crug'],
    },
    {
        id: 'agentcon-cebu',
        name: 'AgentCon Cebu',
        description: null,
        topics: ['AI and data'],
        link: 'https://www.meetup.com/agentcon-cebu/',
        accounts: ['agentcon-cebu'],
    },
    {
        id: 'spacexai-cebu',
        name: 'SpaceXAI for Cebu',
        description: null,
        topics: ['AI and data'],
        link: 'https://luma.com/spacexai-cebu',
        accounts: ['cal-zEkgxroFqEGTMfw'],
    },
    {
        id: 'enspace-cebu',
        name: 'enspace Cebu',
        description: 'A venue that hosts many Cebu tech events, its own and those of other groups.',
        topics: [],
        link: 'https://www.facebook.com/103078931914363',
        accounts: ['103078931914363'],
    },
];
