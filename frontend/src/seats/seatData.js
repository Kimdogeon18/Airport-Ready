import source from '../../../viewer/seat-data.js?raw'

// The crawler generates this data for the standalone viewer as a JS assignment.
const json = source.trim().slice('window.SEAT_DATA = '.length, -1)
export default JSON.parse(json).layouts
