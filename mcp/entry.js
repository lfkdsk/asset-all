import { DurableObject } from 'cloudflare:workers';
import { serve } from './managed.js';

export class MuseAccount extends DurableObject {
  async fetch(request) {
    return serve(request, this.env, this.ctx.storage);
  }
}

export default {
  fetch(request, env) {
    return env.ACCOUNT.get(env.ACCOUNT.idFromName('owner')).fetch(request);
  },
};
