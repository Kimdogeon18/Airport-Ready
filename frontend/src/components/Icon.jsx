const paths = {
  plane: 'M22 2 9.5 14.5M22 2 15 22l-5.5-7.5L2 9 22 2Z',
  seat: 'M6 4h3v10h9v3H8a2 2 0 0 1-2-2V4Zm2 13v3m8-3v3',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Zm-8 12a2 2 0 0 0 4 0',
  map: 'm3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  accessible: 'M12 4a1 1 0 1 0 0 .01M12 8l1 6h5l3 5-2 1m-6-9h5m-9 1a5 5 0 1 0 6 7',
  bassinet: 'M4 11h16v2a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7v-2Zm1 0V8a5 5 0 0 1 5-5v8m-4 9-1 2m13-2 1 2',
  front: 'M12 20V4m-6 6 6-6 6 6',
  pet: 'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm8 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM4 13h.01m16 0h.01M8 19c-3-2 1-6 4-6s7 4 4 6c-2 1-5-1-8 0Z',
  legroom: 'M3 12h18m-14-4-4 4 4 4m10-8 4 4-4 4',
  chat: 'M21 11a8.5 8.5 0 0 1-9 8 10 10 0 0 1-3.2-.5L4 21l1.3-4.4A7.5 7.5 0 0 1 3 11a9 8 0 0 1 18 0Z',
}

export default function Icon({ name, size = 22 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}
