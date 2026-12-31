interface Listing {
  location?: string;
  country?: string;
  workplaceType?: string;
  employmentType?: string;
  inferredSkills?: string[];
}

export function ListingEvidence({ job }: { job: Listing }) {
  const missing = [job.location, job.country, job.workplaceType, job.employmentType]
    .some(value => !value || value === 'unknown' || value === 'any');
  return <>
    {missing && <p className="text-sm text-amber-400">Partial listing. Check location and employment terms before applying.</p>}
    {!!job.inferredSkills?.length && <p className="text-sm text-slate-400">
      Possible skills from the listing (unconfirmed) / {job.inferredSkills.slice(0, 8).join(', ')}
    </p>}
  </>;
}
