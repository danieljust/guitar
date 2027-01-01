import { analyse, type Analysis } from './analysis';

export type WorkerRequest = { samples: Float32Array; sampleRate: number };
export type WorkerReply = { progress: number } | { analysis: Analysis };

const post = (reply: WorkerReply) => postMessage(reply);

onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  post({ analysis: analyse(data.samples, data.sampleRate, (progress) => post({ progress })) });
};
