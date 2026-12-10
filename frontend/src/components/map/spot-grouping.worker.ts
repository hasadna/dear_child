import { buildSpotGroupFeatures, MinimalSpotInput } from './spot-grouping';

interface WorkerRequestMessage {
  jobId: number;
  items: MinimalSpotInput[];
}

self.onmessage = (event: MessageEvent<WorkerRequestMessage>) => {
  const { jobId, items } = event.data;
  const features = buildSpotGroupFeatures(items);
  self.postMessage({ jobId, features });
};
