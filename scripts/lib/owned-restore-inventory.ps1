function Test-OwnedRestoreInventoryEmpty {
  param(
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{16}$')][string]$Run,
    [Parameter(Mandatory)][scriptblock]$ListDocker
  )
  $prefix="winesnap-owned-restore-$Run"
  # Names detect partially created resources; the run label also detects name drift.
  foreach($query in @(
    @{Arguments=@('container','ls','--all','--filter',"name=^/${prefix}-",'--format','{{.ID}}')},
    @{Arguments=@('container','ls','--all','--filter',"label=winesnap.restore=$Run",'--format','{{.ID}}')},
    @{Arguments=@('network','ls','--filter',"name=^${prefix}$",'--format','{{.ID}}')},
    @{Arguments=@('network','ls','--filter',"label=winesnap.restore=$Run",'--format','{{.ID}}')}
  )){
    try { if(@(& $ListDocker $query.Arguments).Count -ne 0){return $false} }
    catch { return $false }
  }
  return $true
}
