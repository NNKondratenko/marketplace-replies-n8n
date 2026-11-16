//@lib config
// Checks the settings and lists the seller accounts. Tokens are not passed on in items, so they never
// show up in the execution log.
const cfg = readConfig($env);
return cfg.cabinets.map((c) => ({ json: { cabinetId: c.id, name: c.name, marketplace: c.marketplace } }));
