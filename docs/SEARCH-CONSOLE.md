# Search Console data

`search-console.yml` runs every Monday and saves the last 28 days of Google Search Console data to
`data/search-console.json`: totals and the 28 days before, daily clicks and impressions, the top 100 queries, the top
250 pages, and a weekly history (two years). Commits of that file do not redeploy the site (`vercel.json`).

## How it signs in (no stored key)

The job asks GitHub for a short-lived identity token, Google's Workload Identity Federation swaps it for a token for the
service account `search-console-reader`, and that service account is a Restricted (read-only) user on the Search Console
property. Only workflows in `thomaspryor/tech-scorecard` are trusted. There is no key or secret to leak or rotate.
The two values it needs are plain text in the workflow's `env:` block: `GSC_WIF_PROVIDER` and `GSC_SERVICE_ACCOUNT`.
Empty means "not set up yet", and the job then does nothing.

## Setup (done once; redo only if the Google project is deleted)

In Google Cloud Shell (shell.cloud.google.com), signed in as the Search Console owner:

```bash
PROJECT=tech-scorecard-gsc-$RANDOM
gcloud projects create $PROJECT --name="Tech Scorecard" && gcloud config set project $PROJECT
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com searchconsole.googleapis.com
gcloud iam service-accounts create search-console-reader --display-name="Search Console reader (read-only)"
gcloud iam workload-identity-pools create github --location=global --display-name=GitHub
gcloud iam workload-identity-pools providers create-oidc tech-scorecard --location=global --workload-identity-pool=github \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition="assertion.repository=='thomaspryor/tech-scorecard'"
NUM=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
gcloud iam service-accounts add-iam-policy-binding search-console-reader@$PROJECT.iam.gserviceaccount.com \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUM/locations/global/workloadIdentityPools/github/attribute.repository/thomaspryor/tech-scorecard"
echo "GSC_WIF_PROVIDER: projects/$NUM/locations/global/workloadIdentityPools/github/providers/tech-scorecard"
echo "GSC_SERVICE_ACCOUNT: search-console-reader@$PROJECT.iam.gserviceaccount.com"
```

Then in Search Console: Settings, Users and permissions, Add user, the service account's email, permission Restricted.
Put the two printed values in the workflow and run it by hand once.

## If it fails

- `List properties` returns no matching site: the service account was removed from Search Console users. Re-add it.
- `Google token exchange` or `Service account token` fails: the Google project or its pool was deleted or changed; redo setup.
