import { decodeWithRetry } from './decoder.js';
onmessage = ({ data }) => {
  const result = decodeWithRetry(data.start, data.sightings, { ...data.options, onProgress: p => postMessage({ progress: p }) });
  postMessage({ result });
};
