import { AngularPage } from './app.po';

describe('angular App', () => {
  let page: AngularPage;

  beforeEach(() => {
    page = new AngularPage();
  });

  it('should show the todo form', () => {
    page.navigateTo();
    expect(page.getInputHint()).toEqual('New TODO');
  });
});
