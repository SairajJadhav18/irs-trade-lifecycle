// Splits db/queries.sql into named queries using "-- @name:" / "-- @desc:" markers.
export interface NamedQuery {
  name: string;
  desc: string;
  sql: string;
}

export function parseNamedQueries(text: string): NamedQuery[] {
  const out: NamedQuery[] = [];
  const blocks = text.split(/^-- @name:/m).slice(1);
  for (const block of blocks) {
    const lines = block.split('\n');
    const name = lines[0].trim();
    let desc = '';
    const body: string[] = [];
    for (const line of lines.slice(1)) {
      if (line.startsWith('-- @desc:')) desc = line.replace('-- @desc:', '').trim();
      else body.push(line);
    }
    const sql = body.join('\n').trim().replace(/;\s*$/, '');
    out.push({ name, desc, sql });
  }
  return out;
}
