export default function Bell(){
 return <svg className="bell" viewBox="0 0 172 120" fill="none" aria-hidden="true">
 <defs>
  <linearGradient id="dome" x1=".1" x2=".58" y1="0" y2="1"><stop stopColor="#ffcc77"/><stop offset=".53" stopColor="#ff9945"/><stop offset="1" stopColor="#ff7137"/></linearGradient>
  <linearGradient id="rim" x2=".04" y2="1"><stop stopColor="#ffa040"/><stop offset="1" stopColor="#fa621e"/></linearGradient>
 </defs>
 <ellipse cx="86" cy="106" rx="54" ry="5" fill="#a56943" opacity=".11"/>
 <g stroke="#492719" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
 <g className="ring">
 <path d="M81 38v-9h10v9" fill="#ee7739"/>
 <rect x="75" y="20" width="22" height="10.5" rx="5" fill="#ffb452"/>
 <path d="M79 24h6" strokeWidth="2.7" stroke="#ffedb4"/>
 <path d="M40 84c.4-30 18.5-49 46-49s46 19 46 49z" fill="url(#dome)"/>
 <path d="M128 80c-.1-22-15-35-24-38 12 9 16 23 15 31-23 5-46 6-76 4l-.6 4Z" fill="#f86a28" stroke="none"/>
 <path d="M53 63q4-10 15-15m6-2.8 3-1" stroke="#ffe9b9" strokeWidth="5"/>
 <path d="M73 62v6m25-6v6" strokeWidth="5"/>
 <path d="M81 69q4.7 6.4 10 0" strokeWidth="2.7"/>
 <path d="M60 71h5m41 0h5" strokeWidth="4.5" stroke="#f4612c"/>
 <rect x="33" y="81" width="106" height="10" rx="5" fill="url(#rim)"/>
 <path d="M42 84.8h26" stroke="#ffd07f" strokeWidth="2.5"/>
 </g>
 <path d="M37 91h98l6 6c3 3 1 7-3 7H34c-5 0-6-4-3-7z" fill="#563727"/>
 <path d="M39 96h94" stroke="#ac7152" strokeWidth="2.3"/>
 <g stroke="#fa7739" strokeWidth="3.8"><path d="m41 43-10-6m20-5-6-10m80 14 10-9m-3 20 12-4"/></g>
 </g>
 <path d="M19 54q1 10 10 11-9 2-10 11-2-9-10-11 9-1 10-11M115 4q2 11 11 12-10 2-11 12-1-10-11-12 9-1 11-12" fill="#ffb233"/>
 <path d="M149 61c1 9 4 13 12 14-8 1-11 6-12 14-2-9-4-13-12-14 8-1 10-5 12-14Z" fill="#ffb349"/>
 </svg>
}
