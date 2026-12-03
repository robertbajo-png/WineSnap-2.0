# DOM actions for the disposable application fixture. There is no debugger endpoint.
$journeyOrigin = 'http://127.0.0.1:5291'
$journeyOrigins = @($journeyOrigin, 'http://127.0.0.1:5292', 'http://127.0.0.1:54323')
$domHelpers = @'
const find = (selector, root = document) => root?.querySelector(selector);
const plain = (node) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const g = find('section[aria-labelledby="journal-goal"]');
const r = find('section[aria-labelledby="journal-readings"]');
const enabled = (node) => Boolean(node && !node.matches(':disabled') && node.getClientRects().length);
const button = (text, root = document) => [...(root?.querySelectorAll('button') ?? [])].find(
  (node) => plain(node) === text && node.getClientRects().length,
);
const click = (node) => { if (!enabled(node)) return false; node.click(); return true; };
const set = (node, value) => {
  if (!enabled(node)) return false;
  const constructor = node.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(constructor.prototype, 'value').set.call(node, value);
  node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  return node.value === value;
};
const radio = (label) => [...(r?.querySelectorAll('.journal-methods label') ?? [])]
  .find((node) => plain(node) === label)?.querySelector('input');
const history = () => [...(r?.querySelectorAll('.journal-history strong') ?? [])].map(plain);
'@

function Invoke-JourneyDom([string]$Expression, $Value = $null) {
  Assert-ViewerAvailable
  $json = ConvertTo-Json -InputObject $Value -Depth 3 -Compress -EscapeHandling EscapeNonAscii
  $script = "(() => { if (location.origin !== '$journeyOrigin') return false; const p = $json;`n$domHelpers`nreturn ($Expression); })()"
  $task = $view.ExecuteScriptAsync($script)
  Wait-ViewerCondition { $task.IsCompleted }
  $result = $task.GetAwaiter().GetResult()
  if (-not $result -or $result.Length -gt 2048) { throw 'Fixture DOM response refused.' }
  return ConvertFrom-Json -InputObject $result
}

function Wait-JourneyDom([string]$Expression, $Value = $null) {
  Wait-ViewerCondition { (Invoke-JourneyDom $Expression $Value) -eq $true }
}

function Read-JourneyMethod([string]$Label) {
  Wait-JourneyDom 'click(radio(p))' $Label
  Wait-JourneyDom 'radio(p)?.checked === true' $Label
}

function Save-JourneyReading([string]$Method, [string]$Selector, [string]$Value, [string]$Expected) {
  Read-JourneyMethod $Method
  $values = @{
    selector=$Selector; value=$Value
    at=[DateTime]::Now.AddMinutes(-2).ToString('yyyy-MM-ddTHH:mm:ss', [Globalization.CultureInfo]::InvariantCulture)
  }
  Wait-JourneyDom 'set(find(p.selector, r), p.value) && set(find("input[type=datetime-local]", r), p.at)' $values
  Wait-JourneyDom 'click(button("Spara m\u00e4tv\u00e4rde", r))'
  Wait-JourneyDom 'history().length === 1 && history()[0] === p' $Expected
}

function Invoke-JournalViewerJourney($Request) {
  $navigation = @{ blocked=$false; networkDenied=0 }
  $view.add_NavigationStarting({ param($sender, $event)
    $target = [uri]$event.Uri
    if ($viewerFailure.observed -or $target.GetLeftPart([UriPartial]::Authority) -cne $journeyOrigin -or $target.UserInfo -or
      $target.AbsolutePath -cnotin @('/','/login','/onboarding','/kitchen','/me')) {
      $event.Cancel = $true
      $navigation.blocked = $true
    }
  })
  $view.add_FrameNavigationStarting({ param($sender, $event) $event.Cancel = $true })
  $view.add_WebResourceRequested({ param($sender, $event)
    $target = [uri]$event.Request.Uri
    if (-not $viewerFailure.observed -and $target.Scheme -ceq 'http' -and -not $target.UserInfo -and
      $target.GetLeftPart([UriPartial]::Authority) -cin $journeyOrigins) {
      $event.Request.Headers.SetHeader('X-Winesnap-Viewer-Proof', $Request.viewerProof)
    } else {
      $navigation.networkDenied++
      $event.Response = $environment.CreateWebResourceResponse($null, 403, 'Forbidden', 'Cache-Control: no-store')
    }
  })
  $init = $view.AddScriptToExecuteOnDocumentCreatedAsync("if (location.origin === '$journeyOrigin' && window.top === window) localStorage.setItem('lang', 'sv');")
  Wait-ViewerCondition { $init.IsCompleted }
  $null = $init.GetAwaiter().GetResult()

  # A fully transparent, non-activating fixture window preserves the app's visibility checks.
  $form.Opacity = 0
  $form.ClientSize = [Drawing.Size]::new(360, 844)
  [WineSnapWebViewCommandLine]::ShowWithoutActivation($form.Handle)
  $controller.Bounds = [Drawing.Rectangle]::new([Drawing.Point]::Empty, $form.ClientSize)
  $controller.IsVisible = $true
  $report.phase = 'app_navigation_boundary'
  $view.Navigate('https://outside-viewer-fixture.invalid/')
  Wait-ViewerCondition { $navigation.blocked }
  $report.crossOriginNavigationDenied = $true

  $report.phase = 'app_open_login'
  $view.Navigate($journeyOrigin + '/login')
  Wait-JourneyDom '!document.hidden && enabled(button("Logga in"))'
  $report.phase = 'app_password_grant'
  Wait-JourneyDom 'set(find("#email"), p.email) && set(find("#password"), p.password)' @{
    email=$Request.email; password=$Request.password
  }
  Wait-JourneyDom 'click(button("Logga in"))'
  Wait-JourneyDom 'location.pathname === "/" || location.pathname === "/onboarding"'

  if ($Request.step -ceq 'withdraw') {
    $report.phase = 'app_open_rights'
    $view.Navigate($journeyOrigin + '/me')
    Wait-JourneyDom 'click(find("a[href=\"/kitchen#private-journal\"]"))'
    Wait-JourneyDom 'plain(document.body).includes("Dina v\u00e4rden \u00e4r tillf\u00e4lligt dolda") && !find(".journal-history") && !button("Exportera privata uppgifter")'
    $report.phase = 'app_withdraw_held_readings'
    Wait-JourneyDom 'click(button("St\u00e4ng av och radera journalen", r))'
    Wait-JourneyDom 'plain(r).includes("Avst\u00e4ngt")'
    $report.withdrawalWhileHeld = $true
    $view.Reload()
    $report.phase = 'app_withdraw_obsolete_goal'
    Wait-JourneyDom 'plain(g).includes("valet g\u00e4ller en \u00e4ldre informationstext") && !find("form", g) && !button("Exportera privata uppgifter")'
    Wait-JourneyDom 'click(button("St\u00e4ng av och radera m\u00e5let", g))'
    Wait-JourneyDom 'enabled(find("input[type=checkbox]", g))'
    $report.phase = 'app_request_erasure'
    $view.Navigate($journeyOrigin + '/me')
    Wait-JourneyDom 'click(button("Radera mitt konto"))'
    $report.phase = 'app_confirm_erasure'
    Wait-JourneyDom 'click(find("[role=alertdialog] [role=checkbox]"))'
    Wait-JourneyDom 'find("[role=alertdialog] [role=checkbox]")?.getAttribute("aria-checked") === "true"'
    $report.phase = 'app_submit_erasure'
    Wait-JourneyDom 'click(button("Radera kontot", find("[role=alertdialog]")))'
    $report.phase = 'app_erasure_receipt'
    Wait-JourneyDom 'plain(document.body).includes("Raderingen \u00e4r beg\u00e4rd och forts\u00e4tter i bakgrunden.")'
    return
  }

  $report.phase = 'app_open_journal'
  $view.Navigate($journeyOrigin + '/kitchen#private-journal')
  if ($Request.step -ceq 'peer') {
    Wait-JourneyDom 'plain(document.body).includes("Den privata vyn \u00e4r inte tillg\u00e4nglig f\u00f6r det h\u00e4r kontot") && !g && !r'
    $report.peerDenied = $true
    return
  }

  $report.phase = 'app_independent_choices'
  Wait-JourneyDom 'enabled(find("input[type=checkbox]", g)) && enabled(find("input[type=checkbox]", r))'
  Wait-JourneyDom 'innerWidth >= 260 && innerWidth <= 420 && document.documentElement.scrollWidth <= innerWidth + 1'
  $form.ClientSize = [Drawing.Size]::new(1280, 900)
  $controller.Bounds = [Drawing.Rectangle]::new([Drawing.Point]::Empty, $form.ClientSize)
  Wait-JourneyDom 'innerWidth >= 900 && document.documentElement.scrollWidth <= innerWidth + 1'
  $form.ClientSize = [Drawing.Size]::new(360, 844)
  $controller.Bounds = [Drawing.Rectangle]::new([Drawing.Point]::Empty, $form.ClientSize)
  Wait-JourneyDom 'innerWidth >= 260 && innerWidth <= 420'
  $report.compactAndWideLayoutVerified = $true
  if (-not (Invoke-JourneyDom '!find("input[type=checkbox]", g).checked && !find("input[type=checkbox]", r).checked && !enabled(button("Aktivera m\u00e5ltidsm\u00e5l", g)) && !enabled(button("Aktivera journal", r))')) {
    throw 'The journal choices were not initially independent and inactive.'
  }
  Wait-JourneyDom 'click(find("input[type=checkbox]", g))'
  if (-not (Invoke-JourneyDom '!find("input[type=checkbox]", r).checked && !enabled(button("Aktivera journal", r))')) {
    throw 'Selecting the meal goal also changed the readings choice.'
  }
  Wait-JourneyDom 'click(button("Aktivera m\u00e5ltidsm\u00e5l", g))'
  Wait-JourneyDom 'set(find("form input", g), "41,53")'
  Wait-JourneyDom 'click(button("Spara m\u00e5l", g))'
  Wait-JourneyDom 'enabled(button("Radera m\u00e5let", g)) && !find("input[type=checkbox]", r)?.checked'
  $report.independentChoices = $true
  Wait-JourneyDom 'click(find("input[type=checkbox]", r))'
  Wait-JourneyDom 'click(button("Aktivera journal", r))'

  $now = [DateTime]::Now.AddMinutes(-2).ToString('yyyy-MM-ddTHH:mm:ss', [Globalization.CultureInfo]::InvariantCulture)
  $report.phase = 'app_invalid_reading'
  Wait-JourneyDom 'set(find("input[inputmode=decimal]", r), "-1") && set(find("input[type=datetime-local]", r), p)' $now
  Wait-JourneyDom 'click(button("Spara m\u00e4tv\u00e4rde", r))'
  Wait-JourneyDom 'plain(find("[role=alert]", r)).includes("Kontrollera v\u00e4rde, enhet och tid") && history().length === 0'
  $report.invalidReadingDenied = $true

  $report.phase = 'app_blood_reading'
  Save-JourneyReading 'Blod' 'input[inputmode=decimal]' '7,381' '7,381 mmol/L'
  $report.phase = 'app_breath_reading'
  Save-JourneyReading 'Utandning' 'input[inputmode=decimal]' '421,013' '421,013 ppm'
  $report.phase = 'app_urine_reading'
  $trace = [string]::Concat('Sp', [char]0xE5, 'r')
  Save-JourneyReading 'Urin' 'form select' 'trace' $trace
  Read-JourneyMethod 'Blod'
  Wait-JourneyDom 'history().length === 1 && history()[0] === "7,381 mmol/L"'
  $report.methodsSeparated = $true

  $report.phase = 'app_protected_export'
  Wait-JourneyDom 'click(button("Exportera privata uppgifter"))'
  Wait-JourneyDom '/winesnap-journal-\d{8}-\d{6}-[a-f0-9]{32}\.json/.test(plain(find(".journal-export-result")))'
  $report.protectedExport = $true

  $report.phase = 'app_web_storage_privacy'
  if (-not (Invoke-JourneyDom '!/(7[,.]381|421[,.]013|41[,.]53)/.test(JSON.stringify(localStorage) + JSON.stringify(sessionStorage))')) {
    throw 'Synthetic private values appeared in persistent browser storage.'
  }
  $report.noPrivateValuesInWebStorage = $true
  $report.phase = 'app_pagehide_privacy'
  if (-not (Invoke-JourneyDom '(() => { window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })); return !find(".journal-history strong") && !find("section[aria-labelledby=journal-goal] form"); })()')) {
    throw 'Private values did not clear on page hide.'
  }
  $report.phase = 'app_pageshow_revalidation'
  $null = Invoke-JourneyDom '(window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })), true)'
  Wait-JourneyDom 'history().length === 1 && history()[0] === "7,381 mmol/L"'
  $report.pageHideClearedAndReturnRevalidated = $true
}
