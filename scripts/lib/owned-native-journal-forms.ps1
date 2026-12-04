# The test shell keeps the same journal operations and revisions as the web app.
$formsCulture = [Globalization.CultureInfo]::InvariantCulture
$formsTime = "yyyy-MM-dd'T'HH:mm:sszzz"
$formsMethods = @('blood','breath','urine')
$formsUnits = @{ blood='mmol/L'; breath='ppm'; urine='category' }
$formsCategories = @('negative','trace','small','moderate','large')
$formsCategoryLabels = @('Negativ','Spår','Liten','Måttlig','Stor')

function Add-FormsLabel($Parent, [string]$Text) {
  $label = [Windows.Forms.Label]::new()
  $label.AutoSize = $true; $label.MaximumSize = [Drawing.Size]::new(280, 0); $label.Text = $Text
  $Parent.Controls.Add($label)
  return $label
}

function Add-FormsButton($Parent, [string]$Text, [scriptblock]$Click) {
  $button = [Windows.Forms.Button]::new()
  $button.AutoSize = $true; $button.MinimumSize = [Drawing.Size]::new(0, 29); $button.Text = $Text
  $Parent.Controls.Add($button)
  $button.add_Click($Click)
  return $button
}

function Add-FormsChoice($Parent, [string]$Text) {
  $box = [Windows.Forms.CheckBox]::new()
  $box.AutoSize = $true; $box.MaximumSize = [Drawing.Size]::new(280, 0); $box.Text = $Text
  $Parent.Controls.Add($box)
  return $box
}

function Add-FormsInput($Parent, [string]$Name, [int]$Length) {
  $null = Add-FormsLabel $Parent $Name
  $inputBox = [Windows.Forms.TextBox]::new()
  $inputBox.Width = 256; $inputBox.MaxLength = $Length; $inputBox.AccessibleName = $Name
  $Parent.Controls.Add($inputBox)
  return $inputBox
}

function Add-FormsOptions($Parent, [string]$Name, [string[]]$Options) {
  $null = Add-FormsLabel $Parent $Name
  $combo = [Windows.Forms.ComboBox]::new()
  $combo.DropDownStyle = 'DropDownList'; $combo.Width = 256; $combo.AccessibleName = $Name
  $combo.Items.AddRange($Options); $combo.SelectedIndex = 0
  $Parent.Controls.Add($combo)
  return $combo
}

function New-FormsTab($Tabs, [string]$Title) {
  $tab = [Windows.Forms.TabPage]::new($Title)
  $panel = [Windows.Forms.FlowLayoutPanel]::new()
  $panel.Dock = 'Fill'; $panel.FlowDirection = 'TopDown'; $panel.WrapContents = $false
  $panel.AutoScroll = $true; $panel.Padding = [Windows.Forms.Padding]::new(12)
  $tab.Controls.Add($panel); $Tabs.TabPages.Add($tab)
  return $panel
}

function Set-FormsLifetime($View) {
  $View.timer = [Windows.Forms.Timer]::new(); $View.timer.Interval = 250
  $View.timer.add_Tick({ if (Test-FormsPrivateSession) { Test-FormsExpiry } })
  $View.form.add_Deactivate({ Clear-FormsJournal })
}

function New-FormsErasureStatus {
  $form = [Windows.Forms.Form]::new()
  $form.Text = 'WineSnap - Raderingsstatus (test)'
  $form.ShowInTaskbar = $false; $form.Opacity = 0
  $form.ClientSize = [Drawing.Size]::new(360, 185)
  $form.MinimumSize = [Drawing.Size]::new(330, 160)
  $form.Font = [Drawing.Font]::new('Segoe UI', 10)
  $panel = [Windows.Forms.FlowLayoutPanel]::new()
  $panel.Dock = 'Fill'; $panel.FlowDirection = 'TopDown'; $panel.WrapContents = $false
  $panel.AutoScroll = $true; $panel.Padding = [Windows.Forms.Padding]::new(12)
  $form.Controls.Add($panel)
  $g = @{ form=$form; statusOnly=$true; lastStatus=0 }
  $g.status = Add-FormsLabel $panel 'Raderingsstatus har inte kontrollerats.'
  $g.checkErasure = Add-FormsButton $panel 'Kontrollera raderingsstatus' {
    Submit-FormsAction 'account-erasure' @{ action='check_delete_account' }
  }
  Set-FormsLifetime $g
  return $g
}

function New-FormsJournal($PortionEstimate) {
  $form = [Windows.Forms.Form]::new()
  $form.Text = 'WineSnap - Privata uppgifter (test)'
  $form.ShowInTaskbar = $false; $form.Opacity = 0
  $form.ClientSize = [Drawing.Size]::new(520, 610)
  $form.MinimumSize = [Drawing.Size]::new(330, 400)
  $form.Font = [Drawing.Font]::new('Segoe UI', 10)
  $tabs = [Windows.Forms.TabControl]::new(); $tabs.Dock = 'Fill'
  $form.Controls.Add($tabs)
  $goal = New-FormsTab $tabs 'Måltidsmål'
  $measure = New-FormsTab $tabs 'Mätningar'
  $rights = New-FormsTab $tabs 'Mina uppgifter'
  $g = @{ form=$form; tabs=$tabs; paused=$true; entries=@(); lastStatus=0; portionEstimate=$PortionEstimate }
  $statusBand = [Windows.Forms.Panel]::new(); $statusBand.Dock = 'Bottom'; $statusBand.Height = 66
  $form.Controls.Add($statusBand)
  $g.status = Add-FormsLabel $statusBand 'Inga privata uppgifter visas.'
  $g.status.Location = [Drawing.Point]::new(12, 6)
  $null = Add-FormsLabel $goal 'Bara ditt nuvarande mål sparas. Det säger inte vad du faktiskt har ätit.'
  $g.goalStatus = Add-FormsLabel $goal 'Av'
  $g.goalAccept = Add-FormsChoice $goal 'Jag är vuxen och vill spara mitt eget frivilliga mål.'
  $g.goalEnable = Add-FormsButton $goal 'Aktivera måltidsmål' { Set-FormsChoice 'goal' $true }
  $g.grams = Add-FormsInput $goal 'Tillgängliga kolhydrater (g)' 10
  $g.period = Add-FormsOptions $goal 'Period' @('Per måltid','Per dag')
  $g.goalSave = Add-FormsButton $goal 'Spara mål' {
    $period = if ($ui.period.SelectedIndex -eq 0) { 'meal' } else { 'day' }
    $data = @{ grams=$ui.grams.Text.Trim().Replace(',', '.'); period=$period }
    Submit-FormsAction 'journal' @{ action='setGoal'; revision=$ui.state.goalChoice.revision; goal=$data }
  }
  $g.goalDelete = Add-FormsButton $goal 'Radera mål' { Submit-FormsAction 'journal' @{ action='deleteGoal'; revision=$ui.state.goalChoice.revision } }
  $g.goalDisable = Add-FormsButton $goal 'Stäng av och radera målet' { Set-FormsChoice 'goal' $false }
  $g.comparison = Add-FormsLabel $goal ''

  $null = Add-FormsLabel $measure 'Mätningen sparas med metod och tid i högst 90 dagar. Inga medicinska slutsatser dras.'
  $g.readingsStatus = Add-FormsLabel $measure 'Av'
  $g.readingsAccept = Add-FormsChoice $measure 'Jag är vuxen och vill spara mina egna manuella mätningar.'
  $g.readingsEnable = Add-FormsButton $measure 'Aktivera journal' { Set-FormsChoice 'readings' $true }
  $g.method = Add-FormsOptions $measure 'Metod' @('Blod','Utandning','Urin')
  $g.unitLabel = Add-FormsLabel $measure 'mmol/L'
  $g.number = Add-FormsInput $measure 'Mätvärde' 10
  $g.category = Add-FormsOptions $measure 'Ketostix' $formsCategoryLabels
  $g.at = Add-FormsInput $measure 'Mättid (ÅÅÅÅ-MM-DDTHH:MM:SS+TT:MM)' 25
  $g.readingAdd = Add-FormsButton $measure 'Spara mätvärde' { Write-FormsReading $false }
  $g.readingEdit = Add-FormsButton $measure 'Uppdatera vald mätning' { Write-FormsReading $true }
  $g.readingDelete = Add-FormsButton $measure 'Radera vald mätning' {
    $entry = $ui.entries[$ui.history.SelectedIndex]
    Submit-FormsAction 'journal' @{ action='deleteReading'; revision=$ui.state.readingsChoice.revision; id=$entry.id; entryRevision=$entry.revision }
  }
  $g.history = [Windows.Forms.ListBox]::new(); $g.history.Width = 256; $g.history.Height = 88
  $g.history.AccessibleName = 'Mätningar för vald metod'; $measure.Controls.Add($g.history)
  $g.readingsDisable = Add-FormsButton $measure 'Stäng av och radera journalen' { Set-FormsChoice 'readings' $false }

  $null = Add-FormsLabel $rights 'Valen är separata och frivilliga. Mätningar sparas högst 90 dagar och är inte avsedda för medicinska beslut.'
  $null = Add-FormsLabel $rights 'En krypterad återställningskopia gäller högst sju dagar. En sparad export är en separat, okrypterad fil i den privata mappen.'
  $g.refresh = Add-FormsButton $rights 'Hämta aktuellt läge' { Submit-FormsAction 'journal' @{ action='read' } }
  $g.export = Add-FormsButton $rights 'Exportera privata uppgifter' {
    Submit-FormsAction 'export' @{ action='export'; goalRevision=$ui.state.goalChoice.revision; readingsRevision=$ui.state.readingsChoice.revision }
  }
  $g.eraseConfirm = Add-FormsChoice $rights 'Jag vill radera kontot och dess privata uppgifter.'
  $g.erase = Add-FormsButton $rights 'Begär kontoradering' {
    if ($ui.eraseConfirm.Checked) { Submit-FormsAction 'account-erasure' @{ action='delete_account'; confirm='delete_account' } }
  }
  $g.checkErasure = Add-FormsButton $rights 'Kontrollera raderingsstatus' {
    Submit-FormsAction 'account-erasure' @{ action='check_delete_account' }
  }
  $g.goalAccept.add_CheckedChanged({ Sync-FormsButtons })
  $g.readingsAccept.add_CheckedChanged({ Sync-FormsButtons })
  $g.eraseConfirm.add_CheckedChanged({ Sync-FormsButtons })
  $g.method.add_SelectedIndexChanged({ Update-FormsHistory })
  $g.history.add_SelectedIndexChanged({
    if ($ui.reviving) { return }
    $index = $ui.history.SelectedIndex
    if ($index -ge 0 -and $index -lt $ui.entries.Count) {
      $reading = $ui.entries[$index].reading
      $ui.at.Text = [DateTimeOffset]::Parse($reading.at, $formsCulture).ToString($formsTime, $formsCulture)
      if ($reading.method -ceq 'urine') { $ui.category.SelectedIndex = [array]::IndexOf($formsCategories, $reading.value) }
      else { $ui.number.Text = $reading.value.Replace('.', ',') }
    }
    Sync-FormsButtons
  })
  Set-FormsLifetime $g
  return $g
}

function Sync-FormsButtons {
  if (-not $ui) { return }
  $goal = $ui.state.goalChoice; $measure = $ui.state.readingsChoice
  $ready = $null -ne $ui.state -and -not $ui.paused
  $goalEdit = $ready -and $goal.enabled -and -not $goal.needsReview
  $measureEdit = $ready -and $measure.enabled -and -not $measure.needsReview
  $ui.goalAccept.Enabled = $ready -and -not $goal.enabled
  $ui.readingsAccept.Enabled = $ready -and -not $measure.enabled
  $ui.goalEnable.Enabled = $ui.goalAccept.Enabled -and $ui.goalAccept.Checked
  $ui.readingsEnable.Enabled = $ui.readingsAccept.Enabled -and $ui.readingsAccept.Checked
  $ui.goalDisable.Enabled = $goal.enabled -eq $true
  $ui.readingsDisable.Enabled = $measure.enabled -eq $true
  $ui.grams.Enabled = $goalEdit; $ui.period.Enabled = $goalEdit; $ui.goalSave.Enabled = $goalEdit
  $ui.goalDelete.Enabled = $goalEdit -and $null -ne $ui.state.goal
  $ui.at.Enabled = $measureEdit; $ui.number.Enabled = $measureEdit; $ui.category.Enabled = $measureEdit
  $ui.readingAdd.Enabled = $measureEdit
  $ui.readingEdit.Enabled = $measureEdit -and $ui.history.SelectedIndex -ge 0
  $ui.readingDelete.Enabled = $ui.readingEdit.Enabled
  $ui.export.Enabled = $goalEdit -or $measureEdit
  $ui.erase.Enabled = $null -ne $ui.state -and $ui.eraseConfirm.Checked
}

function Update-FormsHistory {
  if (-not $ui) { return }
  $method = $formsMethods[$ui.method.SelectedIndex]
  $ui.reviving = $true
  try {
    $ui.number.Clear(); $ui.at.Clear(); $ui.category.SelectedIndex = 0
    $ui.history.Items.Clear()
    $ui.entries = @($ui.state.readings | Where-Object { $_.reading.method -ceq $method })
    $ui.unitLabel.Text = if ($method -ceq 'urine') { 'Kategori (Ketostix)' } else { $formsUnits[$method] }
    $ui.category.Visible = $method -ceq 'urine'; $ui.number.Visible = $method -cne 'urine'
    foreach ($entry in $ui.entries) {
      $value = if ($method -ceq 'urine') { $formsCategoryLabels[[array]::IndexOf($formsCategories, $entry.reading.value)] }
        else { $entry.reading.value.Replace('.', ',') }
      $null = $ui.history.Items.Add($value + ' | ' + $entry.reading.at)
    }
  } finally { $ui.reviving = $false }
  Sync-FormsButtons
}

function Clear-FormsJournal {
  if (-not $ui) { return }
  $ui.state = $null; $ui.deadline = $null; $ui.paused = $true
  $ui.exportReceipt = $null; $ui.erasureQueued = $false
  if ($ui.statusOnly) { $ui.status.Text = 'Raderingsstatus har inte kontrollerats.'; return }
  $ui.goalAccept.Checked = $false; $ui.readingsAccept.Checked = $false; $ui.eraseConfirm.Checked = $false
  $ui.grams.Clear(); $ui.period.SelectedIndex = 0
  Update-FormsComparison
  $ui.goalStatus.Text = 'Inget mål visas'; $ui.readingsStatus.Text = 'Inga mätningar visas'
  $ui.status.Text = 'Inga privata uppgifter visas.'
  Update-FormsHistory
}

function Test-FormsPrivateSession {
  if ($ui.sessionEnded) { return $false }
  $launcherAlive = $false
  try { $launcherAlive = $formsLauncher -and -not $formsLauncher.HasExited }
  catch {}
  if ($launcherAlive -and (Test-FormsProcessDiagnostics)) { return $true }
  $ui.sessionEnded = $true
  $ui.endReason = if ($launcherAlive) { 'diagnostics_lost' } else { 'launcher_exit' }
  $ui.timer.Stop()
  try {
    $ui.form.Hide()
    $ui.portionEstimate = $null
    Clear-FormsJournal
    $ui.form.Enabled = $false
  } finally { $ui.form.Close() }
  return $false
}

function Test-FormsExpiry {
  if ($ui.deadline -and [DateTimeOffset]::UtcNow -ge $ui.deadline) { Clear-FormsJournal }
}

function Update-FormsComparison {
  $ui.comparison.Text = ''; $ui.comparisonVerdict = $null
  $goal = $ui.state.goal
  if ($ui.paused -or -not $goal -or -not $ui.state.goalChoice.enabled -or $ui.state.goalChoice.needsReview -or
    -not $ui.deadline -or [DateTimeOffset]::UtcNow -ge $ui.deadline) { return }
  if ($goal.period -ceq 'day') {
    $ui.comparisonVerdict = 'daily-unverified'
    $ui.comparison.Text = 'Ett dagsmål jämförs inte med en enskild receptportion.'
    return
  }
  if ($null -eq $ui.portionEstimate) {
    $ui.comparisonVerdict = 'incomplete'
    $ui.comparison.Text = 'Komplett kolhydratunderlag per receptportion saknas.'
    return
  }
  $grams = [double]$ui.portionEstimate
  $within = $grams -le [double]::Parse($goal.grams, $formsCulture)
  $ui.comparisonVerdict = if ($within) { 'within' } else { 'above' }
  $relation = if ($within) { 'inom' } else { 'över' }
  $estimate = $grams.ToString('0.###', [Globalization.CultureInfo]::GetCultureInfo('sv-SE'))
  $ui.comparison.Text = "Uppskattat $estimate g per receptportion, $relation ditt måltidsmål."
}

function Restore-FormsView($Reply) {
  if ($Reply.maintenancePaused -eq $true) {
    if ($null -ne $Reply.validUntil -or $null -ne $Reply.state.goal -or $Reply.state.readings.Count) { throw 'Unexpected paused response.' }
  } else {
    $expires = [DateTimeOffset]::Parse($Reply.validUntil, $formsCulture)
    if ($expires -le [DateTimeOffset]::UtcNow) { throw 'Expired journal response.' }
    $ui.deadline = $expires
  }
  if ($null -eq $Reply.state -or $Reply.state.readings.Count -gt 600) { throw 'Unexpected journal response.' }
  $ui.state = $Reply.state; $ui.paused = $Reply.maintenancePaused -eq $true
  $ui.goalStatus.Text = if ($ui.state.goalChoice.needsReview) { 'Tidigare val behöver granskas' } elseif ($ui.state.goalChoice.enabled) { 'På' } else { 'Av' }
  $ui.readingsStatus.Text = if ($ui.state.readingsChoice.needsReview) { 'Tidigare val behöver granskas' } elseif ($ui.state.readingsChoice.enabled) { 'På' } else { 'Av' }
  if ($ui.state.goal) {
    $ui.grams.Text = $ui.state.goal.grams.Replace('.', ',')
    $ui.period.SelectedIndex = if ($ui.state.goal.period -ceq 'meal') { 0 } else { 1 }
  }
  $ui.status.Text = if ($ui.paused) { 'Privata uppgifter är tillfälligt dolda.' } else { 'Aktuellt läge hämtat.' }
  Update-FormsComparison
  Update-FormsHistory
}

function Submit-FormsAction([string]$Path, [hashtable]$Body) {
  if (-not (Test-FormsPrivateSession)) { return }
  if ($ui.statusOnly -and ($Path -cne 'account-erasure' -or $Body.action -cne 'check_delete_account' -or $Body.Count -ne 1)) { return }
  Test-FormsExpiry
  if ($Body.action -cnotin @('read','check_delete_account') -and -not $ui.state) { return }
  Clear-FormsJournal
  $ui.lastStatus = 0
  try {
    $result = Invoke-FormsRequest $Path $Body
    if (-not (Test-FormsPrivateSession)) { return }
    $ui.lastStatus = $result.status
    if ($Path -ceq 'journal' -and $result.status -eq 200) { Restore-FormsView $result.body; return }
    if ($Path -ceq 'export' -and $result.status -eq 200 -and $result.body.Count -eq 1 -and
      $result.body.file -cmatch '^winesnap-journal-\d{8}-\d{6}-[a-f0-9]{32}\.json$') {
      $ui.exportReceipt = $result.body.file
      $ui.status.Text = "Export sparad i den privata mappen:`n$($ui.exportReceipt)"; return
    }
    if ($Path -ceq 'account-erasure' -and $result.body.Count -eq 2 -and
      $result.body.complete -eq $false -and $result.body.queued -is [bool]) {
      if (($Body.action -ceq 'delete_account' -and $result.status -eq 202 -and $result.body.queued) -or
        ($Body.action -ceq 'check_delete_account' -and $result.status -eq 200)) {
        $ui.erasureQueued = $result.body.queued
        $ui.status.Text = if ($ui.erasureQueued) { 'Begäran är mottagen. Kontot är ännu inte bekräftat raderat.' }
          else { 'Ingen raderingsbegäran är bekräftad.' }
        return
      }
    }
  } catch {
    if (-not (Test-FormsPrivateSession)) { return }
    Clear-FormsJournal
  }
  $ui.status.Text = switch -CaseSensitive ($Body.action) {
    'read' { 'Privata uppgifter kunde inte hämtas.' }
    'export' { 'Ingen ny export kunde bekräftas.' }
    'delete_account' { 'Raderingsbegäran kunde inte bekräftas. Kontrollera raderingsstatus.' }
    'check_delete_account' { 'Raderingsstatus kunde inte bekräftas.' }
    default { 'Ändringen kunde inte bekräftas. Hämta aktuellt läge.' }
  }
}

function Set-FormsChoice([string]$Feature, [bool]$Enable) {
  $key = $Feature + 'Choice'
  $accept = if ($Feature -ceq 'goal') { $ui.goalAccept } else { $ui.readingsAccept }
  if ($Enable -and -not $accept.Checked) { return }
  $body = @{ action=$(if ($Enable) { 'enable' } else { 'disable' }); feature=$Feature; revision=$ui.state[$key].revision }
  if ($Enable) { $body.notice = 1 }
  Submit-FormsAction 'journal' $body
}

function Write-FormsReading([bool]$Edit) {
  $method = $formsMethods[$ui.method.SelectedIndex]
  $time = [DateTimeOffset]::MinValue
  if (-not [DateTimeOffset]::TryParseExact($ui.at.Text, $formsTime, $formsCulture, [Globalization.DateTimeStyles]::None, [ref]$time)) {
    $ui.lastStatus = 0; $ui.status.Text = 'Mättiden behöver datum, tid och tidszon.'; return
  }
  $reading = @{ method=$method; unit=$formsUnits[$method]; at=$time.ToString($formsTime, $formsCulture) }
  if ($method -ceq 'urine') { $reading.scale = 'ketostix-acetoacetate'; $reading.value = $formsCategories[$ui.category.SelectedIndex] }
  else { $reading.value = $ui.number.Text.Trim().Replace(',', '.') }
  $body = @{ action='addReading'; revision=$ui.state.readingsChoice.revision; reading=$reading }
  if ($Edit) {
    $entry = $ui.entries[$ui.history.SelectedIndex]
    $body.action = 'editReading'; $body.id = $entry.id; $body.entryRevision = $entry.revision
  }
  Submit-FormsAction 'journal' $body
}
