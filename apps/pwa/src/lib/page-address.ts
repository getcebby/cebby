/**
 * The part after the # stays in the browser: on the pages our emails link to, it is the
 * key to someone's subscription. So feedback never sends it, and the server never keeps it.
 */
export const withoutHash = (address: string): string => address.split('#')[0]!;
