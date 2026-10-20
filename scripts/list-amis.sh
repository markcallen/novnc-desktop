#!/usr/bin/env bash
# List noVNC Desktop AMIs owned by the active AWS account across US and Canada regions.

set -euo pipefail

usage() {
  cat <<'USAGE'
Usage: bash scripts/list-amis.sh

Lists all matching public and private AMIs owned by the active AWS account
in one table, newest first. Requires the AWS CLI and jq.
Defaults to us-east-1, us-east-2, us-west-1, us-west-2, and ca-central-1.

Environment:
  REGIONS          Space- or comma-separated regions to search.
  AMI_NAME_PREFIX  AMI name prefix (default: novnc-desktop-ubuntu-24.04).
USAGE
}

if [[ ${1:-} == --help || ${1:-} == -h ]]; then
  usage
  exit 0
fi
if (( $# > 0 )); then
  echo "ERROR: unknown argument: $1" >&2
  usage >&2
  exit 1
fi

region_input="${REGIONS:-us-east-1 us-east-2 us-west-1 us-west-2 ca-central-1}"
region_input="${region_input//,/ }"
read -r -a regions <<< "$region_input"
if (( ${#regions[@]} == 0 )); then
  echo "ERROR: REGIONS must include at least one AWS region." >&2
  exit 1
fi

ami_name_prefix="${AMI_NAME_PREFIX:-novnc-desktop-ubuntu-24.04}"

if ! command -v aws >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1; then
  echo "ERROR: aws CLI and jq are required." >&2
  exit 1
fi

list_images() {
  local region images
  for region in "${regions[@]}"; do
    images=$(aws ec2 describe-images \
      --region "$region" \
      --owners self \
      --filters "Name=name,Values=${ami_name_prefix}-*" \
      --query 'Images[*].{ImageId:ImageId,Name:Name,Public:Public,CreationDate:CreationDate,State:State}' \
      --output json) || return 1
    jq -c --arg region "$region" '.[] | . + {Region: $region}' <<< "$images" || return 1
  done
}

rows=$(list_images | jq -sr '
  sort_by(.CreationDate) | reverse | .[] |
  [.CreationDate, .Region, .ImageId, (if .Public then "public" else "private" end), .State, .Name] | @tsv
')

printf '%-24s  %-12s  %-21s  %-7s  %-10s  %s\n' \
  'CREATED' 'REGION' 'AMI ID' 'ACCESS' 'STATE' 'NAME'
printf '%-24s  %-12s  %-21s  %-7s  %-10s  %s\n' \
  '------------------------' '------------' '---------------------' '-------' '----------' '----'

if [[ -z "$rows" ]]; then
  echo 'No matching AMIs found.'
  exit 0
fi

while IFS=$'\t' read -r created region image_id access state name; do
  printf '%-24s  %-12s  %-21s  %-7s  %-10s  %s\n' \
    "$created" "$region" "$image_id" "$access" "$state" "$name"
done <<< "$rows"
