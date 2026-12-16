import { presign } from './s3.js';

export const getSignedUrl = async (client, command, options) => presign(client, command, options);
