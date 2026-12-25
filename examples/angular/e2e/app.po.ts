import { browser, element, by } from 'protractor';

export class AngularPage {
  navigateTo() {
    return browser.get('/');
  }

  getInputHint() {
    return element(by.css('app-root input')).getAttribute('placeholder');
  }
}
