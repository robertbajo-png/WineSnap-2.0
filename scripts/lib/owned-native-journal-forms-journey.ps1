function Read-FormsFixtureState {
  $ui.tabs.SelectedIndex = 2
  $ui.refresh.PerformClick()
}

function Set-FormsFixtureReading([int]$Method, [string]$Number, [string]$At, [int]$Category = 0) {
  $ui.tabs.SelectedIndex = 1
  $ui.method.SelectedIndex = $Method
  $ui.at.Text = $At
  if ($Method -eq 2) { $ui.category.SelectedIndex = $Category }
  else { $ui.number.Text = $Number }
  $ui.readingAdd.PerformClick()
}

function Watch-FormsFixtureClosure {
  $ui.form.add_FormClosing({
    $ui.clearedBeforeClosing = $ui.sessionEnded -and -not $ui.timer.Enabled -and
      -not $ui.form.Visible -and -not $ui.tabs.Enabled -and $null -eq $ui.state -and
      $null -eq $ui.portionEstimate -and -not $ui.grams.Text -and -not $ui.history.Items.Count -and
      -not $ui.number.Text -and -not $ui.at.Text -and -not $ui.comparison.Text -and -not $ui.exportReceipt
    Submit-FormsAction 'journal' @{ action='read' }
  })
}

function Invoke-FormsDiagnosticLossJourney([bool]$LateReply) {
  $report.phase = 'wait_for_diagnostic_loss'
  $ui.tabs.SelectedIndex = 1
  $ui.history.SelectedIndex = 0
  Assert-FormsCheck (-not $ui.paused -and $ui.grams.Text -and $ui.number.Text -and $ui.at.Text -and
    $ui.history.Items.Count -and $ui.comparison.Text -and $ui.form.IsHandleCreated -and
    -not $formsLauncher.HasExited -and (Test-FormsProcessDiagnostics))
  $freshUntil = $ui.deadline
  $sequence = $script:formsRequestSequence + [int]$LateReply
  Watch-FormsFixtureClosure
  try {
    if ($LateReply) { Read-FormsFixtureState }
    else { [IO.File]::Open($formsDiagnosticMarker, [IO.FileMode]::CreateNew).Dispose() }
    $wait = [Diagnostics.Stopwatch]::StartNew()
    while (-not $ui.sessionEnded -and $wait.ElapsedMilliseconds -lt 4000) {
      [Windows.Forms.Application]::DoEvents()
      Start-Sleep -Milliseconds 20
    }
    Assert-FormsCheck ([IO.File]::Exists($formsDiagnosticMarker) -and $ui.endReason -ceq 'diagnostics_lost' -and
      -not $formsLauncher.HasExited -and $ui.form.IsDisposed -and $ui.clearedBeforeClosing -and
      [DateTimeOffset]::UtcNow -lt $freshUntil -and $script:formsRequestSequence -eq $sequence)
    if ($LateReply) { Assert-FormsCheck ($ui.lastStatus -eq 0) }
  } finally { [IO.File]::Delete($formsDiagnosticMarker) }
  Assert-FormsCheck (Test-FormsProcessDiagnostics)
  Submit-FormsAction 'journal' @{ action='read' }
  Assert-FormsCheck ($ui.form.IsDisposed -and -not $ui.state -and $script:formsRequestSequence -eq $sequence)
  $report.clearedAndClosedOnDiagnosticLoss = $true
  if ($LateReply) { $report.lateReplyNotAppliedAfterDiagnosticLoss = $true }
}

function Invoke-FormsJournalJourney([string]$Step) {
  if ($Step -ceq 'erasure_status') {
    $report.phase = 'reopened_erasure_status'
    Assert-FormsCheck ($ui.statusOnly -and -not $ui.tabs -and -not $ui.portionEstimate -and
      -not $ui.erase -and -not $ui.export -and -not $ui.state -and $ui.checkErasure.Visible -and
      $ui.form.Controls.Count -eq 1 -and $ui.checkErasure.Parent.Controls.Count -eq 2)
    Submit-FormsAction 'journal' @{ action='read' }
    Submit-FormsAction 'export' @{ action='export' }
    Submit-FormsAction 'account-erasure' @{ action='delete_account'; confirm='delete_account' }
    Assert-FormsCheck ($script:formsRequestSequence -eq 0)
    $ui.checkErasure.PerformClick()
    Assert-FormsCheck ($script:formsRequestSequence -eq 1 -and $ui.lastStatus -eq 200 -and
      $ui.erasureQueued -and -not $ui.state -and -not $ui.exportReceipt -and
      $ui.status.Text -cmatch 'inte bekräftat raderat' -and
      $ui.status.Parent.ClientRectangle.Contains($ui.status.Bounds))
    $report.reopenedWithReceiptOnly = $true
    return
  }
  $report.phase = 'read_state'
  Read-FormsFixtureState
  Assert-FormsCheck ($ui.lastStatus -eq 200)
  if ($Step -cin @('diagnostics_idle','diagnostics_reply')) {
    Invoke-FormsDiagnosticLossJourney ($Step -ceq 'diagnostics_reply')
    return
  }
  if ($Step -cin @('parent_exit','sign_out','switch_account')) {
    $report.phase = 'wait_for_parent_exit'
    $ui.tabs.SelectedIndex = 1
    $ui.history.SelectedIndex = 0
    Assert-FormsCheck (-not $ui.paused -and $ui.grams.Text -and $ui.number.Text -and $ui.at.Text -and
      $ui.history.Items.Count -and $ui.comparison.Text -and $ui.portionEstimate -and
      $ui.form.IsHandleCreated -and -not $formsLauncher.HasExited)
    $freshUntil = $ui.deadline
    $sequence = $script:formsRequestSequence + [int]($Step -ceq 'switch_account')
    Watch-FormsFixtureClosure
    Write-FormsFrame @{ kind='parent_exit_ready' }
    if ($Step -ceq 'switch_account') { Read-FormsFixtureState }
    $wait = [Diagnostics.Stopwatch]::StartNew()
    while (-not $ui.sessionEnded -and $wait.ElapsedMilliseconds -lt 4000) {
      [Windows.Forms.Application]::DoEvents()
      Start-Sleep -Milliseconds 20
    }
    Assert-FormsCheck ($formsLauncher.HasExited -and $ui.endReason -ceq 'launcher_exit' -and $ui.clearedBeforeClosing -and $ui.form.IsDisposed -and
      [DateTimeOffset]::UtcNow -lt $freshUntil -and $script:formsRequestSequence -eq $sequence)
    $report.clearedAndClosedAfterLauncherExit = $true
    return
  }
  if ($Step -ceq 'without_estimate') {
    Assert-FormsCheck (-not $ui.paused -and $ui.state.goalChoice.enabled -and $ui.state.goal.period -ceq 'meal' -and
      $ui.comparisonVerdict -ceq 'incomplete' -and $ui.comparison.Text -cnotmatch '\d')
    $report.missingPortionDidNotCompare = $true
    return
  }
  if ($Step -ceq 'held') {
    $report.phase = 'held_rights'
    Assert-FormsCheck ($ui.paused -and $ui.state.goalChoice.enabled -and $ui.state.readingsChoice.enabled -and
      -not $ui.export.Enabled -and -not $ui.grams.Text -and -not $ui.history.Items.Count -and
      -not $ui.comparison.Text -and -not $ui.comparisonVerdict)
    $ui.tabs.SelectedIndex = 1
    $ui.readingsDisable.PerformClick()
    Assert-FormsCheck ($ui.lastStatus -eq 503 -and -not $ui.state -and -not $ui.export.Enabled -and
      -not $ui.readingsDisable.Enabled -and $ui.status.Visible -and $ui.tabs.SelectedIndex -eq 1 -and
      $ui.status.Text -cmatch '^Ändringen kunde inte bekräftas')
    Read-FormsFixtureState
    Assert-FormsCheck ($ui.lastStatus -eq 200 -and $ui.paused -and -not $ui.state.readingsChoice.enabled -and $ui.state.goalChoice.enabled)
    $report.withdrawalReconciledWithoutReplay = $true
    $ui.tabs.SelectedIndex = 0
    $ui.goalDisable.PerformClick()
    Assert-FormsCheck ($ui.lastStatus -eq 200 -and -not $ui.state.goalChoice.enabled -and -not $ui.state.readings.Count)
    $report.withdrawalWhileHeld = $true
    $report.comparisonHiddenWhileHeld = $true
    $ui.tabs.SelectedIndex = 2
    $ui.checkErasure.PerformClick()
    Assert-FormsCheck ($ui.lastStatus -eq 200 -and -not $ui.erasureQueued -and -not $ui.state -and
      -not $ui.erase.Enabled -and $ui.status.Text -ceq 'Ingen raderingsbegäran är bekräftad.')
    Read-FormsFixtureState
    $ui.erase.PerformClick()
    Assert-FormsCheck (-not $ui.erasureQueued)
    $ui.eraseConfirm.Checked = $true
    $ui.erase.PerformClick()
    Assert-FormsCheck ($ui.lastStatus -eq 503 -and -not $ui.erasureQueued -and -not $ui.state -and
      -not $ui.erase.Enabled -and $ui.status.Text -cmatch '^Raderingsbegäran kunde inte bekräftas')
    Read-FormsFixtureState
    Assert-FormsCheck ($ui.lastStatus -eq 401 -and -not $ui.state -and -not $ui.export.Enabled)
    $ui.checkErasure.PerformClick()
    Assert-FormsCheck ($ui.lastStatus -eq 200 -and $ui.erasureQueued -and -not $ui.state -and
      -not $ui.export.Enabled -and $ui.status.Text -cmatch 'inte bekräftat raderat')
    $report.erasureReconciledWithoutReplay = $true
    $report.erasureReceiptConfirmed = $true
    return
  }

  $report.phase = 'independent_choices'
  Assert-FormsCheck (-not $ui.state.goalChoice.enabled -and -not $ui.state.readingsChoice.enabled -and -not $ui.comparison.Text)
  $ui.tabs.SelectedIndex = 0
  Assert-FormsCheck (-not $ui.goalEnable.Enabled)
  $ui.goalEnable.PerformClick()
  Assert-FormsCheck (-not $ui.state.goalChoice.enabled)
  $ui.goalAccept.Checked = $true
  $ui.goalEnable.PerformClick()
  Assert-FormsCheck ($ui.state.goalChoice.enabled -and -not $ui.state.readingsChoice.enabled)
  $ui.grams.Text = '43,125'
  $ui.goalSave.PerformClick()
  Assert-FormsCheck ($ui.state.goal.grams -ceq '43.125' -and $ui.state.goal.period -ceq 'meal')
  $report.phase = 'portion_comparison'
  Assert-FormsCheck ($ui.comparisonVerdict -ceq 'within' -and $ui.comparison.Text -cmatch '43,125')
  $ui.grams.Text = '43,124'
  $ui.goalSave.PerformClick()
  Assert-FormsCheck ($ui.comparisonVerdict -ceq 'above')
  $ui.period.SelectedIndex = 1
  $ui.grams.Text = '43,125'
  $ui.goalSave.PerformClick()
  Assert-FormsCheck ($ui.state.goal.period -ceq 'day' -and $ui.comparisonVerdict -ceq 'daily-unverified' -and $ui.comparison.Text -cnotmatch '\d')
  $ui.period.SelectedIndex = 0
  $ui.goalSave.PerformClick()
  Assert-FormsCheck ($ui.state.goal.period -ceq 'meal' -and $ui.comparisonVerdict -ceq 'within')
  $report.portionComparisonPassed = $true
  $ui.tabs.SelectedIndex = 1
  Assert-FormsCheck (-not $ui.readingsEnable.Enabled)
  $ui.readingsAccept.Checked = $true
  $ui.readingsEnable.PerformClick()
  Assert-FormsCheck ($ui.state.readingsChoice.enabled -and $ui.state.goal.grams -ceq '43.125')
  $report.independentChoices = $true

  $report.phase = 'method_specific_inputs'
  $stamp = [DateTimeOffset]::UtcNow.AddMinutes(-2).ToOffset([TimeSpan]::FromHours(1)).ToString($formsTime, $formsCulture)
  Set-FormsFixtureReading 0 '-5' $stamp
  Assert-FormsCheck ($ui.lastStatus -eq 400 -and -not $ui.state)
  Read-FormsFixtureState
  Assert-FormsCheck ($ui.lastStatus -eq 200 -and $ui.state.readings.Count -eq 0)
  $report.invalidReadingDenied = $true
  Set-FormsFixtureReading 0 '6,281' $stamp
  Assert-FormsCheck ($ui.lastStatus -eq 200 -and $ui.history.Items.Count -eq 1 -and $ui.unitLabel.Text -ceq 'mmol/L')
  Set-FormsFixtureReading 1 '411,301' $stamp
  Assert-FormsCheck ($ui.lastStatus -eq 200 -and $ui.history.Items.Count -eq 1 -and $ui.unitLabel.Text -ceq 'ppm')
  Set-FormsFixtureReading 2 '' $stamp 1
  Assert-FormsCheck ($ui.lastStatus -eq 200 -and $ui.history.Items.Count -eq 1 -and $ui.entries[0].reading.value -ceq 'trace')
  $ui.method.SelectedIndex = 0
  Assert-FormsCheck ($ui.history.Items.Count -eq 1 -and $ui.entries[0].reading.value -ceq '6.281')
  $ui.history.SelectedIndex = 0
  $ui.number.Text = '6,381'
  $ui.readingEdit.PerformClick()
  Assert-FormsCheck ($ui.lastStatus -eq 200 -and $ui.state.readings.Count -eq 3 -and $ui.entries[0].reading.value -ceq '6.381')
  Set-FormsFixtureReading 0 '11,012' $stamp
  $extra = -1
  for ($i = 0; $i -lt $ui.entries.Count; $i++) {
    if ($ui.entries[$i].reading.value -ceq '11.012') { $extra = $i; break }
  }
  Assert-FormsCheck ($extra -ge 0 -and $ui.state.readings.Count -eq 4)
  $ui.history.SelectedIndex = $extra
  $ui.readingDelete.PerformClick()
  Assert-FormsCheck ($ui.lastStatus -eq 200 -and $ui.state.readings.Count -eq 3 -and $ui.history.Items.Count -eq 1)
  foreach ($entry in $ui.state.readings) {
    Assert-FormsCheck ($entry.reading.unit -ceq $formsUnits[$entry.reading.method] -and
      [DateTimeOffset]::Parse($entry.reading.at, $formsCulture) -eq [DateTimeOffset]::Parse($stamp, $formsCulture))
  }
  $report.methodsSeparated = $true; $report.editAndDeletePassed = $true

  $report.phase = 'view_and_export'
  foreach ($size in @([Drawing.Size]::new(360, 740), [Drawing.Size]::new(800, 640))) {
    $ui.form.ClientSize = $size
    [Windows.Forms.Application]::DoEvents()
    Assert-FormsCheck ($ui.at.Right -le $ui.at.Parent.ClientSize.Width -and
      $ui.history.Right -le $ui.history.Parent.ClientSize.Width -and
      $ui.status.Parent.Top -ge $ui.tabs.Bottom -and $ui.status.Parent.ClientRectangle.Contains($ui.status.Bounds))
  }
  $report.compactAndWideControlsFit = $true
  $ui.deadline = [DateTimeOffset]::UtcNow.AddSeconds(-1)
  Test-FormsExpiry
  Assert-FormsCheck (-not $ui.state -and -not $ui.grams.Text -and -not $ui.history.Items.Count -and -not $ui.export.Enabled -and
    -not $ui.comparison.Text -and -not $ui.comparisonVerdict)
  $report.expiryClearedView = $true
  Read-FormsFixtureState
  Assert-FormsCheck ($ui.lastStatus -eq 200 -and $ui.state.readings.Count -eq 3)
  $ui.export.PerformClick()
  Assert-FormsCheck ($ui.lastStatus -eq 200 -and $ui.exportReceipt -and -not $ui.state -and
    $ui.status.Text.EndsWith($ui.exportReceipt) -and $ui.status.Parent.ClientRectangle.Contains($ui.status.Bounds))
  $report.exportReceipt = $ui.exportReceipt
  $report.exportReceiptOnly = $true
  Read-FormsFixtureState
  Assert-FormsCheck ($ui.lastStatus -eq 200 -and -not $ui.exportReceipt -and -not $ui.erasureQueued)
}
